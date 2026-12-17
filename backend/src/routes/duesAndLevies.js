const express = require('express');
const { getPool, withTransaction } = require('../db');
const { authenticate, requireStaff, requireRole } = require('../middleware/auth');
const { toPesewas, toCedis, calculateLevyShares, formatGhc } = require('../utils/currency');
const { logAudit } = require('../utils/audit');

const router = express.Router();

async function applyAdvanceCreditToObligation(client, memberId, obligationId, duePesewas, dueDate) {
  const { rows: credits } = await client.query(
    `SELECT id, remaining_pesewas FROM advance_credits
     WHERE member_id = $1 AND remaining_pesewas > 0
     ORDER BY id ASC`,
    [memberId]
  );
  let paid = 0;
  for (const c of credits) {
    if (paid >= duePesewas) break;
    const avail = Number(c.remaining_pesewas);
    const take = Math.min(avail, duePesewas - paid);
    await client.query(
      `UPDATE advance_credits SET remaining_pesewas = remaining_pesewas - $1, updated_at = NOW() WHERE id = $2`,
      [take, c.id]
    );
    paid += take;
  }
  if (paid > 0) {
    const status = paid >= duePesewas ? (new Date(dueDate) > new Date() ? 'Paid Ahead' : 'Paid') : 'Partially Paid';
    await client.query(
      `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
      [paid, status, obligationId]
    );
  }
}

// List all welfare dues
router.get('/dues', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT d.*,
              COUNT(o.id) AS assigned_count,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS total_expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS total_collected_pesewas
       FROM welfare_dues d
       LEFT JOIN member_obligations o ON o.welfare_due_id = d.id
       GROUP BY d.id
       ORDER BY d.created_at DESC`
    );
    res.json({
      dues: rows.map((r) => ({
        ...r,
        amount: toCedis(r.amount_pesewas),
        totalExpected: toCedis(r.total_expected_pesewas),
        totalCollected: toCedis(r.total_collected_pesewas),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Create welfare due (Draft or Active) and assign to selected or all active members
router.post('/dues', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const {
      title,
      amount,
      frequency = 'Monthly',
      startDate = null,
      startTime = '08:00',
      paymentDeadline,
      deadlineTime = '23:59',
      description = '',
      paymentInstructions = '',
      memberIds,
      status = 'Active',
    } = req.body;
    if (!title || !amount || !paymentDeadline) {
      return res.status(400).json({ error: 'Title, amount, and payment deadline are required' });
    }
    const amountPesewas = toPesewas(amount);
    if (amountPesewas <= 0) return res.status(400).json({ error: 'Amount must be greater than 0' });

    const result = await withTransaction(async (client) => {
      const { rows: dueRows } = await client.query(
        `INSERT INTO welfare_dues (title, amount_pesewas, frequency, start_date, start_time, payment_deadline, deadline_time, description, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [title.trim(), amountPesewas, frequency, startDate || null, startTime, paymentDeadline, deadlineTime, description.trim(), status === 'Draft' ? 'Draft' : 'Active', req.auth.id]
      );
      const due = dueRows[0];

      let assignedCount = 0;
      if (status !== 'Draft') {
        let targetMembers;
        if (Array.isArray(memberIds) && memberIds.length > 0) {
          const { rows } = await client.query(`SELECT id FROM members WHERE id = ANY($1::int[])`, [memberIds]);
          targetMembers = rows;
        } else {
          const { rows } = await client.query(`SELECT id FROM members WHERE status = 'Active'`);
          targetMembers = rows;
        }
        for (const m of targetMembers) {
          const { rows: obRows } = await client.query(
            `INSERT INTO member_obligations
              (member_id, obligation_type, welfare_due_id, title, amount_due_pesewas, due_date, status)
             VALUES ($1, 'welfare_due', $2, $3, $4, $5, 'Unpaid') RETURNING id`,
            [m.id, due.id, due.title, amountPesewas, paymentDeadline]
          );
          await applyAdvanceCreditToObligation(client, m.id, obRows[0].id, amountPesewas, paymentDeadline);
        }
        assignedCount = targetMembers.length;
      }

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: status === 'Draft' ? 'DUES_DRAFT_SAVED' : 'DUES_CREATED',
          targetType: 'welfare_due',
          targetId: due.id,
          description: `${status === 'Draft' ? 'Saved draft' : 'Created'} welfare due "${due.title}" (${formatGhc(amountPesewas)}) for ${assignedCount} members`,
        },
        client
      );

      return { due, assignedCount };
    });

    res.status(201).json({
      due: { ...result.due, amount: toCedis(result.due.amount_pesewas) },
      assignedCount: result.assignedCount,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Preview Program Levy Calculation before publishing
router.post('/levies/preview', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { totalCost, memberCount } = req.body;
    const totalCostPesewas = toPesewas(totalCost);
    const count = parseInt(memberCount, 10);
    const { baseShare, remainder } = calculateLevyShares(totalCostPesewas, count);

    res.json({
      totalCostPesewas,
      totalCost: toCedis(totalCostPesewas),
      memberCount: count,
      baseSharePesewas: baseShare,
      baseShare: toCedis(baseShare),
      membersWithExtraPesewa: remainder,
      maxShare: toCedis(remainder > 0 ? baseShare + 1 : baseShare),
      exactTotalVerified: baseShare * count + remainder === totalCostPesewas,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// List all program levies
router.get('/levies', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT l.*,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS total_assigned_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS total_collected_pesewas
       FROM program_levies l
       LEFT JOIN member_obligations o ON o.program_levy_id = l.id
       GROUP BY l.id
       ORDER BY l.created_at DESC`
    );
    res.json({
      levies: rows.map((r) => ({
        ...r,
        totalCost: toCedis(r.total_cost_pesewas),
        baseShare: toCedis(r.base_share_pesewas),
        totalAssigned: toCedis(r.total_assigned_pesewas),
        totalCollected: toCedis(r.total_collected_pesewas),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Create & publish program levy
router.post('/levies', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const {
      programName,
      description = '',
      totalCost,
      paymentDeadline,
      paymentInstructions = '',
      memberIds,
    } = req.body;

    if (!programName || !totalCost || !paymentDeadline) {
      return res.status(400).json({ error: 'Program name, total cost, and payment deadline are required' });
    }

    const totalCostPesewas = toPesewas(totalCost);

    const result = await withTransaction(async (client) => {
      let targetMembers;
      if (Array.isArray(memberIds) && memberIds.length > 0) {
        const { rows } = await client.query(
          `SELECT id, full_name, phone_number FROM members WHERE id = ANY($1::int[]) ORDER BY id ASC`,
          [memberIds]
        );
        targetMembers = rows;
      } else {
        const { rows } = await client.query(
          `SELECT id, full_name, phone_number FROM members WHERE status = 'Active' ORDER BY id ASC`
        );
        targetMembers = rows;
      }

      if (targetMembers.length === 0) {
        throw Object.assign(new Error('No applicable members found'), { status: 400 });
      }

      const { baseShare, remainder, shares } = calculateLevyShares(
        totalCostPesewas,
        targetMembers.length
      );

      const { rows: levyRows } = await client.query(
        `INSERT INTO program_levies
          (program_name, description, total_cost_pesewas, applicable_member_count, base_share_pesewas, remainder_pesewas, payment_deadline, payment_instructions, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          programName.trim(),
          description.trim(),
          totalCostPesewas,
          targetMembers.length,
          baseShare,
          remainder,
          paymentDeadline,
          paymentInstructions.trim(),
          req.auth.id,
        ]
      );
      const levy = levyRows[0];

      for (let i = 0; i < targetMembers.length; i++) {
        const { rows: obRows } = await client.query(
          `INSERT INTO member_obligations
            (member_id, obligation_type, program_levy_id, title, amount_due_pesewas, due_date, status)
           VALUES ($1, 'program_levy', $2, $3, $4, $5, 'Unpaid') RETURNING id`,
          [targetMembers[i].id, levy.id, levy.program_name, shares[i], paymentDeadline]
        );
        await applyAdvanceCreditToObligation(client, targetMembers[i].id, obRows[0].id, shares[i], paymentDeadline);
      }

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'LEVY_CREATED',
          targetType: 'program_levy',
          targetId: levy.id,
          description: `Created program levy "${levy.program_name}" (${formatGhc(totalCostPesewas)} across ${targetMembers.length} members, base share ${formatGhc(baseShare)})`,
          newValue: {
            programName: levy.program_name,
            totalCostPesewas,
            memberCount: targetMembers.length,
            baseSharePesewas: baseShare,
          },
        },
        client
      );

      return { levy, assignedCount: targetMembers.length };
    });

    res.status(201).json({
      levy: {
        ...result.levy,
        totalCost: toCedis(result.levy.total_cost_pesewas),
        baseShare: toCedis(result.levy.base_share_pesewas),
      },
      assignedCount: result.assignedCount,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Get single Welfare Due details + member breakdown
router.get('/dues/:id', authenticate, requireStaff, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: dueRows } = await getPool().query(`SELECT * FROM welfare_dues WHERE id = $1`, [id]);
    if (dueRows.length === 0) return res.status(404).json({ error: 'Welfare due not found' });
    const due = dueRows[0];
    const { rows: obs } = await getPool().query(
      `SELECT o.*, m.member_number, m.full_name, m.phone_number
       FROM member_obligations o
       JOIN members m ON m.id = o.member_id
       WHERE o.welfare_due_id = $1
       ORDER BY m.full_name ASC`,
      [id]
    );
    const totalExpected = obs.reduce((s, o) => s + Number(o.amount_due_pesewas), 0);
    const totalCollected = obs.reduce((s, o) => s + Number(o.amount_paid_pesewas), 0);
    const paidCount = obs.filter((o) => o.status === 'Paid' || o.status === 'Paid Ahead').length;
    const partialCount = obs.filter((o) => o.status === 'Partially Paid').length;
    const unpaidCount = obs.filter((o) => o.status === 'Unpaid').length;
    const overdueCount = obs.filter((o) => o.status === 'Overdue').length;
    res.json({
      contribution: {
        ...due,
        category: 'Welfare Due',
        amount: toCedis(due.amount_pesewas),
        totalExpected: toCedis(totalExpected),
        totalCollected: toCedis(totalCollected),
        outstanding: toCedis(Math.max(0, totalExpected - totalCollected)),
        percentage: totalExpected > 0 ? Math.round((totalCollected / totalExpected) * 100) : 0,
        paidCount,
        partialCount,
        unpaidCount,
        overdueCount,
      },
      members: obs.map((o) => ({
        memberId: o.member_id,
        memberNumber: o.member_number,
        fullName: o.full_name,
        phoneNumber: o.phone_number,
        expected: toCedis(o.amount_due_pesewas),
        paid: toCedis(o.amount_paid_pesewas),
        outstanding: toCedis(Math.max(0, Number(o.amount_due_pesewas) - Number(o.amount_paid_pesewas))),
        status: o.status,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Update Welfare Due (extend deadline / close / cancel)
router.patch('/dues/:id', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { paymentDeadline, status } = req.body;
    const { rows: prevRows } = await getPool().query(`SELECT * FROM welfare_dues WHERE id = $1`, [id]);
    if (prevRows.length === 0) return res.status(404).json({ error: 'Welfare due not found' });
    const prev = prevRows[0];
    const { rows } = await getPool().query(
      `UPDATE welfare_dues SET payment_deadline = COALESCE($1, payment_deadline), status = COALESCE($2, status) WHERE id = $3 RETURNING *`,
      [paymentDeadline || null, status || null, id]
    );
    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'DUES_UPDATED',
      targetType: 'welfare_due',
      targetId: id,
      description: `Updated welfare due "${prev.title}"`,
      previousValue: { paymentDeadline: prev.payment_deadline, status: prev.status },
      newValue: { paymentDeadline: rows[0].payment_deadline, status: rows[0].status },
    });
    res.json({ due: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Get single Program Levy details + member breakdown
router.get('/levies/:id', authenticate, requireStaff, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: levyRows } = await getPool().query(`SELECT * FROM program_levies WHERE id = $1`, [id]);
    if (levyRows.length === 0) return res.status(404).json({ error: 'Program levy not found' });
    const levy = levyRows[0];
    const { rows: obs } = await getPool().query(
      `SELECT o.*, m.member_number, m.full_name, m.phone_number
       FROM member_obligations o
       JOIN members m ON m.id = o.member_id
       WHERE o.program_levy_id = $1
       ORDER BY m.full_name ASC`,
      [id]
    );
    const totalExpected = obs.reduce((s, o) => s + Number(o.amount_due_pesewas), 0);
    const totalCollected = obs.reduce((s, o) => s + Number(o.amount_paid_pesewas), 0);
    const paidCount = obs.filter((o) => o.status === 'Paid' || o.status === 'Paid Ahead').length;
    const partialCount = obs.filter((o) => o.status === 'Partially Paid').length;
    const unpaidCount = obs.filter((o) => o.status === 'Unpaid').length;
    const overdueCount = obs.filter((o) => o.status === 'Overdue').length;
    res.json({
      contribution: {
        ...levy,
        title: levy.program_name,
        category: 'Program Levy',
        totalCost: toCedis(levy.total_cost_pesewas),
        amount: toCedis(levy.base_share_pesewas),
        totalExpected: toCedis(totalExpected),
        totalCollected: toCedis(totalCollected),
        outstanding: toCedis(Math.max(0, totalExpected - totalCollected)),
        percentage: totalExpected > 0 ? Math.round((totalCollected / totalExpected) * 100) : 0,
        paidCount,
        partialCount,
        unpaidCount,
        overdueCount,
      },
      members: obs.map((o) => ({
        memberId: o.member_id,
        memberNumber: o.member_number,
        fullName: o.full_name,
        phoneNumber: o.phone_number,
        expected: toCedis(o.amount_due_pesewas),
        paid: toCedis(o.amount_paid_pesewas),
        outstanding: toCedis(Math.max(0, Number(o.amount_due_pesewas) - Number(o.amount_paid_pesewas))),
        status: o.status,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Update Program Levy (extend deadline / close / cancel)
router.patch('/levies/:id', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { paymentDeadline, status } = req.body;
    const { rows: prevRows } = await getPool().query(`SELECT * FROM program_levies WHERE id = $1`, [id]);
    if (prevRows.length === 0) return res.status(404).json({ error: 'Program levy not found' });
    const prev = prevRows[0];
    const { rows } = await getPool().query(
      `UPDATE program_levies SET payment_deadline = COALESCE($1, payment_deadline), status = COALESCE($2, status) WHERE id = $3 RETURNING *`,
      [paymentDeadline || null, status || null, id]
    );
    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'LEVY_UPDATED',
      targetType: 'program_levy',
      targetId: id,
      description: `Updated program levy "${prev.program_name}"`,
      previousValue: { paymentDeadline: prev.payment_deadline, status: prev.status },
      newValue: { paymentDeadline: rows[0].payment_deadline, status: rows[0].status },
    });
    res.json({ levy: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

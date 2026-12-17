const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getPool, withTransaction } = require('../db');
const { authenticate, requireStaff, requireRole } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { toCedis } = require('../utils/currency');

const router = express.Router();

async function generateNextMemberNumber(client) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      code += chars[bytes[i] % chars.length];
    }
    const candidate = `TAW-${code}`;
    const { rows } = await client.query(
      `SELECT 1 FROM members WHERE member_number = $1`,
      [candidate]
    );
    if (rows.length === 0) return candidate;
  }
  throw new Error('Could not generate unique member number');
}

// Public self-registration (requires GH₵20 registration fee, status = Pending Approval)
router.post('/self-register', async (req, res, next) => {
  try {
    const {
      fullName,
      phoneNumber,
      platform = 'WhatsApp',
      fathersName = '',
      mothersName = '',
      spousesName = '',
      children = [],
      pin = '1234',
      paymentMethod = 'Mobile Money',
      paymentReference = '',
      registrationFee = 20,
    } = req.body;

    if (!fullName || !phoneNumber || !paymentReference) {
      return res.status(400).json({ error: 'Full name, phone number, and GH₵20 payment reference are required' });
    }
    if (Number(registrationFee) < 20) {
      return res.status(400).json({ error: 'Registration fee of GH₵20.00 is required' });
    }

    const pinHash = await bcrypt.hash(String(pin), 8);
    const created = await withTransaction(async (client) => {
      const memberNumber = await generateNextMemberNumber(client);
      const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(fullName.trim())}&backgroundColor=0f5132`;
      const { rows } = await client.query(
        `INSERT INTO members
          (member_number, full_name, phone_number, platform, fathers_name, mothers_name, spouses_name, status, registration_fee_pesewas, registration_payment_method, registration_payment_ref, avatar_url, pin_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Pending Approval', 2000, $8, $9, $10, $11)
         RETURNING id, member_number, full_name, phone_number, status, registration_payment_method, registration_payment_ref`,
        [
          memberNumber,
          fullName.trim(),
          phoneNumber.trim(),
          platform.trim(),
          fathersName.trim() || null,
          mothersName.trim() || null,
          spousesName.trim() || null,
          paymentMethod,
          paymentReference.trim(),
          avatarUrl,
          pinHash,
        ]
      );
      const member = rows[0];

      // Record GH₵20 registration fee obligation + payment + allocation
      const regRef = `TAW-PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const { rows: obRows } = await client.query(
        `INSERT INTO member_obligations (member_id, obligation_type, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
         VALUES ($1, 'registration_fee', 'Membership Registration Fee', 2000, 2000, CURRENT_DATE, 'Paid') RETURNING id`,
        [member.id]
      );
      const { rows: payRows } = await client.query(
        `INSERT INTO payments (transaction_ref, member_id, category, amount_pesewas, payment_date, payment_method, external_reference, notes)
         VALUES ($1, $2, 'general', 2000, CURRENT_DATE, $3, $4, 'Membership Registration Fee') RETURNING id`,
        [regRef, member.id, paymentMethod, paymentReference.trim()]
      );
      await client.query(
        `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, 2000)`,
        [payRows[0].id, obRows[0].id]
      );

      if (Array.isArray(children)) {
        for (const child of children) {
          if (child && child.childName && child.childName.trim()) {
            await client.query(
              `INSERT INTO member_children (member_id, child_name, child_age) VALUES ($1, $2, $3)`,
              [
                member.id,
                child.childName.trim(),
                child.childAge !== '' && child.childAge !== undefined
                  ? parseInt(child.childAge, 10)
                  : null,
              ]
            );
          }
        }
      }

      await logAudit(
        {
          actorType: 'member',
          actorId: member.id,
          actorName: member.full_name,
          actionType: 'MEMBER_SELF_REGISTERED',
          targetType: 'member',
          targetId: member.member_number,
          description: `Self-registered ${member.full_name} (${member.member_number}) with GH₵20.00 fee (${paymentMethod}: ${paymentReference.trim()}) — Pending Approval`,
        },
        client
      );

      return member;
    });

    res.status(201).json({
      member: created,
      message: 'Registration submitted! Your account is pending executive approval.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A member with this phone number already exists' });
    }
    next(err);
  }
});

// Approve pending member (Staff only)
router.post('/:id/approve', authenticate, requireStaff, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const approved = await withTransaction(async (client) => {
      const { rows: prevRows } = await client.query(`SELECT * FROM members WHERE id = $1`, [targetId]);
      if (prevRows.length === 0) return null;
      const prev = prevRows[0];

      const { rows } = await client.query(
        `UPDATE members SET status = 'Active', approved_by = $1, approved_at = NOW(), updated_at = NOW() WHERE id = $2
         RETURNING id, member_number, full_name, phone_number, status, approved_by, approved_at`,
        [req.auth.fullName, targetId]
      );

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'MEMBER_APPROVED',
          targetType: 'member',
          targetId: prev.member_number,
          description: `Approved pending registration for ${prev.full_name} (${prev.member_number})`,
          previousValue: { status: prev.status },
          newValue: { status: 'Active' },
        },
        client
      );

      return rows[0];
    });

    if (!approved) return res.status(404).json({ error: 'Member not found' });
    res.json({ member: approved });
  } catch (err) {
    next(err);
  }
});

// Reject pending member (Staff only)
router.post('/:id/reject', authenticate, requireStaff, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const { reason = 'Registration rejected by executive' } = req.body || {};
    const rejected = await withTransaction(async (client) => {
      const { rows: prevRows } = await client.query(`SELECT * FROM members WHERE id = $1`, [targetId]);
      if (prevRows.length === 0) return null;
      const prev = prevRows[0];

      const { rows } = await client.query(
        `UPDATE members SET status = 'Inactive', rejected_by = $1, rejected_at = NOW(), rejection_reason = $2, updated_at = NOW() WHERE id = $3
         RETURNING id, member_number, full_name, status`,
        [req.auth.fullName, reason, targetId]
      );

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'MEMBER_REJECTED',
          targetType: 'member',
          targetId: prev.member_number,
          description: `Rejected registration for ${prev.full_name} (${prev.member_number}). Reason: ${reason}`,
        },
        client
      );

      return rows[0];
    });

    if (!rejected) return res.status(404).json({ error: 'Member not found' });
    res.json({ member: rejected });
  } catch (err) {
    next(err);
  }
});

// Member requests a profile change (logged to audit trail for executive review)
router.post('/me/profile-change-request', authenticate, async (req, res, next) => {
  try {
    if (req.auth.kind !== 'member') {
      return res.status(403).json({ error: 'Member access only' });
    }
    const { details } = req.body;
    if (!details || !details.trim()) {
      return res.status(400).json({ error: 'Please describe the change you are requesting' });
    }
    await logAudit({
      actorType: 'member',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'PROFILE_CHANGE_REQUESTED',
      targetType: 'member',
      targetId: req.auth.memberNumber,
      description: `Member ${req.auth.memberNumber} requested profile update: ${details.trim()}`,
    });
    res.status(201).json({ message: 'Profile change request submitted to executives.' });
  } catch (err) {
    next(err);
  }
});

// Get current member's own portal data (General Member, Executive, or Super Admin)
router.get('/me/portal', authenticate, async (req, res, next) => {
  try {
    const memberId = req.auth.kind === 'member' ? req.auth.id : req.auth.memberId;
    if (!memberId) {
      return res.status(404).json({ error: 'No member record linked to this account' });
    }
    const data = await getMemberFullProfile(memberId);
    if (!data) return res.status(404).json({ error: 'Member not found' });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

async function getMemberFullProfile(memberId) {
  const db = getPool();
  const { rows: memberRows } = await db.query(
    `SELECT id, member_number, full_name, phone_number, platform, fathers_name,
            mothers_name, spouses_name, date_registered, status, avatar_url,
            registration_fee_pesewas, registration_payment_method, registration_payment_ref,
            approved_by, approved_at, rejected_by, rejected_at, rejection_reason, created_at
     FROM members WHERE id = $1`,
    [memberId]
  );
  if (memberRows.length === 0) return null;
  const member = memberRows[0];

  const { rows: children } = await db.query(
    `SELECT id, child_name, child_age FROM member_children WHERE member_id = $1 ORDER BY id`,
    [memberId]
  );

  const { rows: obligations } = await db.query(
    `SELECT o.id, o.obligation_type, o.welfare_due_id, o.program_levy_id, o.title,
            o.amount_due_pesewas, o.amount_paid_pesewas, o.due_date, o.status, o.created_at,
            COALESCE(wd.start_date, pl.start_date) AS start_date,
            COALESCE(wd.start_time, pl.start_time) AS start_time,
            COALESCE(wd.deadline_time, pl.deadline_time) AS deadline_time,
            COALESCE(wd.status, pl.status, 'Active') AS contribution_status
     FROM member_obligations o
     LEFT JOIN welfare_dues wd ON wd.id = o.welfare_due_id
     LEFT JOIN program_levies pl ON pl.id = o.program_levy_id
     WHERE o.member_id = $1
     ORDER BY o.due_date ASC, o.id ASC`,
    [memberId]
  );

  const { rows: payments } = await db.query(
    `SELECT id, transaction_ref, category, amount_pesewas, payment_date,
            payment_method, external_reference, notes, is_reversed, reversed_at,
            reversal_reason, created_at
     FROM payments
     WHERE member_id = $1
     ORDER BY payment_date DESC, id DESC`,
    [memberId]
  );

  const { rows: credits } = await db.query(
    `SELECT ac.id, ac.amount_pesewas, ac.remaining_pesewas, ac.notes, ac.created_at, p.transaction_ref
     FROM advance_credits ac
     LEFT JOIN payments p ON p.id = ac.source_payment_id
     WHERE ac.member_id = $1
     ORDER BY ac.created_at DESC`,
    [memberId]
  );

  const { rows: activity } = await db.query(
    `SELECT id, actor_name, action_type, description, previous_value, new_value, created_at
     FROM audit_logs
     WHERE target_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [member.member_number]
  );

  const totalDuePesewas = obligations.reduce((s, o) => s + Number(o.amount_due_pesewas), 0);
  const totalAllocatedPesewas = obligations.reduce((s, o) => s + Number(o.amount_paid_pesewas), 0);
  const totalPaidPesewas = payments
    .filter((p) => !p.is_reversed)
    .reduce((s, p) => s + Number(p.amount_pesewas), 0);
  const outstandingPesewas = Math.max(0, totalDuePesewas - totalAllocatedPesewas);
  const advanceCreditPesewas = credits.reduce((s, c) => s + Number(c.remaining_pesewas || 0), 0);
  const totalAdvanceDepositedPesewas = credits.reduce((s, c) => s + Number(c.amount_pesewas || 0), 0);
  const totalAdvanceUsedPesewas = Math.max(0, totalAdvanceDepositedPesewas - advanceCreditPesewas);

  return {
    member: {
      ...member,
      children,
    },
    summary: {
      totalDuePesewas,
      totalDue: toCedis(totalDuePesewas),
      totalPaidPesewas,
      totalPaid: toCedis(totalPaidPesewas),
      outstandingPesewas,
      outstanding: toCedis(outstandingPesewas),
      advanceCreditPesewas,
      advanceCredit: toCedis(advanceCreditPesewas),
      totalAdvanceDeposited: toCedis(totalAdvanceDepositedPesewas),
      totalAdvanceUsed: toCedis(totalAdvanceUsedPesewas),
    },
    advanceWallet: credits.map((c) => ({
      id: c.id,
      amount: toCedis(c.amount_pesewas),
      remaining: toCedis(c.remaining_pesewas),
      used: toCedis(Math.max(0, Number(c.amount_pesewas) - Number(c.remaining_pesewas))),
      notes: c.notes,
      transactionRef: c.transaction_ref,
      createdAt: c.created_at,
    })),
    obligations: obligations.map((o) => ({
      ...o,
      amount_due: toCedis(o.amount_due_pesewas),
      amount_paid: toCedis(o.amount_paid_pesewas),
      remaining_pesewas: Math.max(0, Number(o.amount_due_pesewas) - Number(o.amount_paid_pesewas)),
      remaining: toCedis(Math.max(0, Number(o.amount_due_pesewas) - Number(o.amount_paid_pesewas))),
    })),
    payments: payments.map((p) => ({
      ...p,
      amount: toCedis(p.amount_pesewas),
    })),
    activity,
  };
}

// List/search members with pagination & counts (Staff only)
router.get('/', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { search = '', status = '', page = '1', limit = '15' } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 15));
    const offset = (pageNum - 1) * limitNum;

    const params = [];
    const where = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      where.push(
        `(m.member_number ILIKE $${idx} OR m.full_name ILIKE $${idx} OR m.phone_number ILIKE $${idx})`
      );
    }
    if (status && ['Active', 'Inactive', 'Pending Approval', 'Rejected', 'Archived'].includes(status)) {
      params.push(status);
      where.push(`m.status = $${params.length}`);
    }

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const db = getPool();

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) AS total FROM members m ${whereClause}`,
      params
    );
    const total = Number(countRows[0].total);

    const { rows } = await db.query(
      `SELECT m.id, m.member_number, m.full_name, m.phone_number, m.platform,
              m.date_registered, m.status, m.avatar_url, m.approved_by, m.approved_at
       FROM members m
       ${whereClause}
       ORDER BY m.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limitNum, offset]
    );

    const { rows: statsRows } = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'Active') AS active_count,
        COUNT(*) FILTER (WHERE status = 'Pending Approval') AS pending_count
      FROM members
    `);
    const { rows: editRows } = await db.query(
      `SELECT COUNT(*) AS edit_count FROM member_edit_requests WHERE status = 'PENDING'`
    );

    res.json({
      members: rows,
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      counts: {
        active: Number(statsRows[0].active_count),
        pending: Number(statsRows[0].pending_count),
        editRequests: Number(editRows[0].edit_count),
      },
    });
  } catch (err) {
    next(err);
  }
});

// List member edit requests (Staff)
router.get('/edit-requests/list', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT r.*, m.member_number, m.full_name AS current_full_name
       FROM member_edit_requests r
       JOIN members m ON m.id = r.member_id
       ORDER BY r.created_at DESC`
    );
    res.json({ editRequests: rows });
  } catch (err) {
    next(err);
  }
});

// Submit a proposed edit request (Executive or Super Admin) - does NOT overwrite official record
router.post('/:id/edit-request', authenticate, requireStaff, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const { fullName, phoneNumber, platform, fathersName, mothersName, spousesName } = req.body;

    const { rows: existing } = await getPool().query(`SELECT * FROM members WHERE id = $1`, [targetId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Member not found' });
    const prev = existing[0];

    const originalValues = {
      fullName: prev.full_name,
      phoneNumber: prev.phone_number,
      platform: prev.platform,
      fathersName: prev.fathers_name || '',
      mothersName: prev.mothers_name || '',
      spousesName: prev.spouses_name || '',
    };
    const proposedValues = {
      fullName: (fullName ?? prev.full_name).trim(),
      phoneNumber: (phoneNumber ?? prev.phone_number).trim(),
      platform: (platform ?? prev.platform).trim(),
      fathersName: (fathersName ?? prev.fathers_name ?? '').trim(),
      mothersName: (mothersName ?? prev.mothers_name ?? '').trim(),
      spousesName: (spousesName ?? prev.spouses_name ?? '').trim(),
    };

    const { rows } = await getPool().query(
      `INSERT INTO member_edit_requests (member_id, requested_by, requested_by_name, original_values, proposed_values, status)
       VALUES ($1, $2, $3, $4, $5, 'PENDING') RETURNING *`,
      [targetId, req.auth.id, req.auth.fullName, JSON.stringify(originalValues), JSON.stringify(proposedValues)]
    );

    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'MEMBER_EDIT_REQUESTED',
      targetType: 'member',
      targetId: prev.member_number,
      description: `Submitted edit request for ${prev.full_name} (${prev.member_number}) — Pending Super Admin Approval`,
      previousValue: originalValues,
      newValue: proposedValues,
    });

    res.status(201).json({ editRequest: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Super Admin: Approve edit request
router.post('/edit-requests/:reqId/approve', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const reqId = parseInt(req.params.reqId, 10);
    const result = await withTransaction(async (client) => {
      const { rows: reqRows } = await client.query(`SELECT * FROM member_edit_requests WHERE id = $1`, [reqId]);
      if (reqRows.length === 0) throw Object.assign(new Error('Edit request not found'), { status: 404 });
      const editReq = reqRows[0];
      if (editReq.status !== 'PENDING') {
        throw Object.assign(new Error('Edit request already processed'), { status: 400 });
      }

      const p = editReq.proposed_values;
      const { rows: memRows } = await client.query(
        `UPDATE members
         SET full_name = $1, phone_number = $2, platform = $3, fathers_name = $4, mothers_name = $5, spouses_name = $6, updated_at = NOW()
         WHERE id = $7 RETURNING member_number, full_name`,
        [p.fullName, p.phoneNumber, p.platform, p.fathersName || null, p.mothersName || null, p.spousesName || null, editReq.member_id]
      );

      await client.query(
        `UPDATE member_edit_requests SET status = 'APPROVED', reviewed_by = $1, reviewed_by_name = $2, reviewed_at = NOW() WHERE id = $3`,
        [req.auth.id, req.auth.fullName, reqId]
      );

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'MEMBER_EDIT_APPROVED',
          targetType: 'member',
          targetId: memRows[0].member_number,
          description: `Approved edit request #${reqId} for ${memRows[0].full_name} (${memRows[0].member_number})`,
          previousValue: editReq.original_values,
          newValue: editReq.proposed_values,
        },
        client
      );

      return memRows[0];
    });
    res.json({ member: result });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Super Admin: Reject edit request
router.post('/edit-requests/:reqId/reject', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const reqId = parseInt(req.params.reqId, 10);
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Rejection reason is required' });
    }
    const { rows: reqRows } = await getPool().query(`SELECT r.*, m.member_number FROM member_edit_requests r JOIN members m ON m.id = r.member_id WHERE r.id = $1`, [reqId]);
    if (reqRows.length === 0) return res.status(404).json({ error: 'Edit request not found' });
    const editReq = reqRows[0];
    if (editReq.status !== 'PENDING') return res.status(400).json({ error: 'Edit request already processed' });

    await getPool().query(
      `UPDATE member_edit_requests SET status = 'REJECTED', reviewed_by = $1, reviewed_by_name = $2, reviewed_at = NOW(), rejection_reason = $3 WHERE id = $4`,
      [req.auth.id, req.auth.fullName, reason.trim(), reqId]
    );

    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'MEMBER_EDIT_REJECTED',
      targetType: 'member',
      targetId: editReq.member_number,
      description: `Rejected edit request #${reqId} for ${editReq.member_number}. Reason: ${reason.trim()}`,
    });

    res.json({ message: 'Edit request rejected' });
  } catch (err) {
    next(err);
  }
});

// Get single member details (Staff or own member)
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (req.auth.kind === 'member' && req.auth.id !== targetId) {
      return res.status(403).json({ error: 'You can only view your own member record' });
    }
    const data = await getMemberFullProfile(targetId);
    if (!data) return res.status(404).json({ error: 'Member not found' });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Register a new member (Staff only)
router.post('/', authenticate, requireStaff, async (req, res, next) => {
  try {
    const {
      fullName,
      phoneNumber,
      platform = 'WhatsApp',
      fathersName = '',
      mothersName = '',
      spousesName = '',
      children = [],
      dateRegistered,
      status = 'Active',
      pin = '1234',
      paymentMethod = 'Cash',
      paymentReference = '',
    } = req.body;

    if (!fullName || !phoneNumber) {
      return res.status(400).json({ error: 'Full name and phone number are required' });
    }
    if (!['Active', 'Inactive'].includes(status)) {
      return res.status(400).json({ error: 'Status must be Active or Inactive' });
    }

    const pinHash = await bcrypt.hash(String(pin), 8);

    const created = await withTransaction(async (client) => {
      const memberNumber = await generateNextMemberNumber(client);
      const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(fullName.trim())}&backgroundColor=0f5132`;
      const { rows } = await client.query(
        `INSERT INTO members
          (member_number, full_name, phone_number, platform, fathers_name, mothers_name, spouses_name, date_registered, status, registration_fee_pesewas, registration_payment_method, registration_payment_ref, avatar_url, pin_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2000, $10, $11, $12, $13)
         RETURNING id, member_number, full_name, phone_number, platform, fathers_name, mothers_name, spouses_name, date_registered, status, avatar_url`,
        [
          memberNumber,
          fullName.trim(),
          phoneNumber.trim(),
          platform.trim(),
          fathersName.trim() || null,
          mothersName.trim() || null,
          spousesName.trim() || null,
          dateRegistered || new Date().toISOString().slice(0, 10),
          status,
          paymentMethod,
          paymentReference.trim() || `CASH-${memberNumber}`,
          avatarUrl,
          pinHash,
        ]
      );
      const member = rows[0];

      // Record GH₵20 registration fee obligation + payment + allocation
      const regRef = `TAW-PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const { rows: obRows } = await client.query(
        `INSERT INTO member_obligations (member_id, obligation_type, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
         VALUES ($1, 'registration_fee', 'Membership Registration Fee', 2000, 2000, CURRENT_DATE, 'Paid') RETURNING id`,
        [member.id]
      );
      const { rows: payRows } = await client.query(
        `INSERT INTO payments (transaction_ref, member_id, category, amount_pesewas, payment_date, payment_method, external_reference, notes)
         VALUES ($1, $2, 'general', 2000, CURRENT_DATE, $3, $4, 'Membership Registration Fee') RETURNING id`,
        [regRef, member.id, paymentMethod, paymentReference.trim()]
      );
      await client.query(
        `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, 2000)`,
        [payRows[0].id, obRows[0].id]
      );

      if (Array.isArray(children)) {
        for (const child of children) {
          if (child && child.childName && child.childName.trim()) {
            await client.query(
              `INSERT INTO member_children (member_id, child_name, child_age) VALUES ($1, $2, $3)`,
              [
                member.id,
                child.childName.trim(),
                child.childAge !== '' && child.childAge !== undefined
                  ? parseInt(child.childAge, 10)
                  : null,
              ]
            );
          }
        }
      }

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'MEMBER_REGISTERED',
          targetType: 'member',
          targetId: member.member_number,
          description: `Registered member ${member.full_name} (${member.member_number})`,
          newValue: { memberNumber: member.member_number, fullName: member.full_name, status: member.status },
        },
        client
      );

      return member;
    });

    res.status(201).json({ member: created });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A member with this phone number already exists' });
    }
    next(err);
  }
});

// Update member status or profile (Staff only)
router.patch('/:id', authenticate, requireStaff, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const { fullName, phoneNumber, platform, status, fathersName, mothersName, spousesName } = req.body;

    const updated = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(`SELECT * FROM members WHERE id = $1`, [targetId]);
      if (existingRows.length === 0) return null;
      const prev = existingRows[0];

      const nextStatus = status || prev.status;
      const { rows } = await client.query(
        `UPDATE members
         SET full_name = $1, phone_number = $2, platform = $3, status = $4,
             fathers_name = $5, mothers_name = $6, spouses_name = $7, updated_at = NOW()
         WHERE id = $8
         RETURNING id, member_number, full_name, phone_number, platform, status`,
        [
          fullName ? fullName.trim() : prev.full_name,
          phoneNumber ? phoneNumber.trim() : prev.phone_number,
          platform ? platform.trim() : prev.platform,
          nextStatus,
          fathersName !== undefined ? fathersName : prev.fathers_name,
          mothersName !== undefined ? mothersName : prev.mothers_name,
          spousesName !== undefined ? spousesName : prev.spouses_name,
          targetId,
        ]
      );

      const actionType =
        nextStatus !== prev.status
          ? nextStatus === 'Active'
            ? 'MEMBER_ACTIVATED'
            : 'MEMBER_DEACTIVATED'
          : 'MEMBER_UPDATED';

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType,
          targetType: 'member',
          targetId: prev.member_number,
          description: `Updated member ${prev.member_number}`,
          previousValue: { fullName: prev.full_name, status: prev.status },
          newValue: { fullName: rows[0].full_name, status: rows[0].status },
        },
        client
      );

      return rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'Member not found' });
    res.json({ member: updated });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

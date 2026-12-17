const express = require('express');
const { getPool } = require('../db');
const { authenticate, requirePermission } = require('../middleware/auth');
const { toCedis } = require('../utils/currency');

const router = express.Router();

// Executive Dashboard Summary + Member Payment Table
router.get('/executive-summary', authenticate, requirePermission('reports.view'), async (req, res, next) => {
  try {
    const db = getPool();

    const { rows: memberRows } = await db.query(
      `SELECT m.id, m.member_number, m.full_name, m.phone_number, m.status,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS allocated_pesewas
       FROM members m
       LEFT JOIN member_obligations o ON o.member_id = m.id
       GROUP BY m.id
       ORDER BY m.member_number ASC`
    );

    const { rows: creditRows } = await db.query(
      `SELECT member_id, COALESCE(SUM(remaining_pesewas), 0) AS credit_pesewas
       FROM advance_credits
       WHERE remaining_pesewas > 0
       GROUP BY member_id`
    );
    const creditMap = new Map(creditRows.map((c) => [c.member_id, Number(c.credit_pesewas)]));

    const { rows: overdueRows } = await db.query(
      `SELECT DISTINCT member_id FROM member_obligations WHERE status = 'Overdue'`
    );
    const overdueSet = new Set(overdueRows.map((r) => r.member_id));

    let totalActiveMembers = 0;
    let pendingApprovalsCount = 0;
    let totalExpectedPesewas = 0;
    let totalCollectedPesewas = 0;
    let totalOutstandingPesewas = 0;
    let totalAdvanceCreditsPesewas = 0;
    let paidMembersCount = 0;
    let overdueMembersCount = 0;

    const memberTable = memberRows.map((m) => {
      if (m.status === 'Active') totalActiveMembers++;
      if (m.status === 'Pending Approval') pendingApprovalsCount++;
      const expected = Number(m.expected_pesewas);
      const paid = Number(m.allocated_pesewas);
      const outstanding = Math.max(0, expected - paid);
      const advanceCredit = creditMap.get(m.id) || 0;

      totalExpectedPesewas += expected;
      totalCollectedPesewas += paid;
      totalOutstandingPesewas += outstanding;
      totalAdvanceCreditsPesewas += advanceCredit;

      let paymentStatus = 'Unpaid';
      if (expected > 0 && outstanding === 0) {
        paymentStatus = advanceCredit > 0 ? 'Paid Ahead' : 'Paid';
        paidMembersCount++;
      } else if (overdueSet.has(m.id)) {
        paymentStatus = 'Overdue';
        overdueMembersCount++;
      } else if (paid > 0) {
        paymentStatus = 'Partially Paid';
      }

      return {
        id: m.id,
        memberNumber: m.member_number,
        fullName: m.full_name,
        phoneNumber: m.phone_number,
        status: m.status,
        expected: toCedis(expected),
        paid: toCedis(paid),
        outstanding: toCedis(outstanding),
        advanceCredit: toCedis(advanceCredit),
        paymentStatus,
      };
    });

    res.json({
      cards: {
        totalActiveMembers,
        pendingApprovalsCount,
        totalExpected: toCedis(totalExpectedPesewas),
        totalCollected: toCedis(totalCollectedPesewas),
        totalOutstanding: toCedis(totalOutstandingPesewas),
        totalAdvanceCredits: toCedis(totalAdvanceCreditsPesewas),
        paidMembersCount,
        overdueMembersCount,
      },
      members: memberTable,
    });
  } catch (err) {
    next(err);
  }
});

// Reports endpoint with filters & full breakdown
router.get('/summary', authenticate, requirePermission('reports.view'), async (req, res, next) => {
  try {
    const db = getPool();
    const { from = '', to = '', type = '' } = req.query;
    const params = [];
    const where = [`o.obligation_type IN ('welfare_due', 'program_levy')`];

    if (type && ['welfare_due', 'program_levy'].includes(type)) {
      params.push(type);
      where.push(`o.obligation_type = $${params.length}`);
    }
    if (from) {
      params.push(from);
      where.push(`o.due_date >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      where.push(`o.due_date <= $${params.length}`);
    }

    const whereClause = `WHERE ${where.join(' AND ')}`;

    const { rows: obs } = await db.query(
      `SELECT o.obligation_type, o.amount_due_pesewas, o.amount_paid_pesewas, o.status
       FROM member_obligations o
       ${whereClause}`,
      params
    );

    let welfareCollected = 0;
    let levyCollected = 0;
    let totalOutstanding = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;
    let overdueCount = 0;
    let paidAheadCount = 0;

    for (const o of obs) {
      const due = Number(o.amount_due_pesewas);
      const paid = Number(o.amount_paid_pesewas);
      if (o.obligation_type === 'welfare_due') welfareCollected += paid;
      if (o.obligation_type === 'program_levy') levyCollected += paid;
      totalOutstanding += Math.max(0, due - paid);
      if (o.status === 'Paid') paidCount++;
      else if (o.status === 'Paid Ahead') paidAheadCount++;
      else if (o.status === 'Partially Paid') partialCount++;
      else if (o.status === 'Overdue') overdueCount++;
      else unpaidCount++;
    }

    const { rows: duesRows } = await db.query(
      `SELECT d.id, d.title, d.payment_deadline,
              COUNT(o.id) AS assigned_count,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS collected_pesewas
       FROM welfare_dues d
       LEFT JOIN member_obligations o ON o.welfare_due_id = d.id
       GROUP BY d.id
       ORDER BY d.created_at DESC`
    );

    const { rows: levyRows } = await db.query(
      `SELECT l.id, l.program_name, l.payment_deadline,
              COUNT(o.id) AS assigned_count,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS collected_pesewas
       FROM program_levies l
       LEFT JOIN member_obligations o ON o.program_levy_id = l.id
       GROUP BY l.id
       ORDER BY l.created_at DESC`
    );

    const mapBreakdown = (r, nameKey) => {
      const exp = Number(r.expected_pesewas);
      const col = Number(r.collected_pesewas);
      return {
        id: r.id,
        title: r[nameKey],
        deadline: r.payment_deadline,
        assignedCount: Number(r.assigned_count),
        expected: toCedis(exp),
        collected: toCedis(col),
        outstanding: toCedis(Math.max(0, exp - col)),
        percentage: exp > 0 ? Math.round((col / exp) * 100) : 0,
      };
    };

    res.json({
      welfareDuesCollected: toCedis(welfareCollected),
      programLeviesCollected: toCedis(levyCollected),
      totalCollected: toCedis(welfareCollected + levyCollected),
      totalOutstanding: toCedis(totalOutstanding),
      breakdown: { paidCount, paidAheadCount, partialCount, unpaidCount, overdueCount },
      dues: duesRows.map((d) => mapBreakdown(d, 'title')),
      levies: levyRows.map((l) => mapBreakdown(l, 'program_name')),
    });
  } catch (err) {
    next(err);
  }
});

// CSV Export of member payment report
router.get('/export-csv', authenticate, requirePermission('reports.view'), async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT m.member_number, m.full_name, m.phone_number, m.status,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS paid_pesewas
       FROM members m
       LEFT JOIN member_obligations o ON o.member_id = m.id
       GROUP BY m.id
       ORDER BY m.member_number ASC`
    );

    const header = 'Member Number,Full Name,Phone Number,Status,Expected (GHC),Paid (GHC),Outstanding (GHC)\n';
    const lines = rows.map((r) => {
      const exp = toCedis(r.expected_pesewas);
      const paid = toCedis(r.paid_pesewas);
      const out = toCedis(Math.max(0, Number(r.expected_pesewas) - Number(r.paid_pesewas)));
      return `"${r.member_number}","${r.full_name}","${r.phone_number}","${r.status}",${exp.toFixed(2)},${paid.toFixed(2)},${out.toFixed(2)}`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="taw-member-report.csv"');
    res.send(header + lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

module.exports = router;

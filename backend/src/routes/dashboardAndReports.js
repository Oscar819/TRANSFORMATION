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

// Individual Collections Dashboard (Welfare Dues + Program Levies + Today's Collection in Africa/Accra)
router.get('/collections', authenticate, requirePermission('reports.view'), async (req, res, next) => {
  try {
    const db = getPool();
    const { rows: duesRows } = await db.query(
      `SELECT d.id, d.title, 'Welfare Due' AS category, 'dues' AS kind, d.created_at,
              d.start_date, d.start_time, d.payment_deadline, d.deadline_time,
              COALESCE(d.status, 'Active') AS status,
              COUNT(o.id) AS assigned_count,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS collected_pesewas,
              COUNT(o.id) FILTER (WHERE o.status IN ('Paid', 'Paid Ahead')) AS paid_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Partially Paid') AS partial_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Unpaid') AS unpaid_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Overdue') AS overdue_count
       FROM welfare_dues d
       LEFT JOIN member_obligations o ON o.welfare_due_id = d.id
       GROUP BY d.id
       ORDER BY d.created_at DESC`
    );

    const { rows: levyRows } = await db.query(
      `SELECT l.id, l.program_name AS title, 'Program Levy' AS category, 'levies' AS kind, l.created_at,
              l.start_date, l.start_time, l.payment_deadline, l.deadline_time,
              COALESCE(l.status, 'Active') AS status,
              COUNT(o.id) AS assigned_count,
              COALESCE(SUM(o.amount_due_pesewas), 0) AS expected_pesewas,
              COALESCE(SUM(o.amount_paid_pesewas), 0) AS collected_pesewas,
              COUNT(o.id) FILTER (WHERE o.status IN ('Paid', 'Paid Ahead')) AS paid_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Partially Paid') AS partial_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Unpaid') AS unpaid_count,
              COUNT(o.id) FILTER (WHERE o.status = 'Overdue') AS overdue_count
       FROM program_levies l
       LEFT JOIN member_obligations o ON o.program_levy_id = l.id
       GROUP BY l.id
       ORDER BY l.created_at DESC`
    );

    // Today's allocations in Africa/Accra timezone
    const { rows: todayRows } = await db.query(
      `SELECT o.welfare_due_id, o.program_levy_id,
              COALESCE(SUM(a.allocated_pesewas), 0) AS today_pesewas
       FROM payment_allocations a
       JOIN payments p ON p.id = a.payment_id
       JOIN member_obligations o ON o.id = a.obligation_id
       WHERE p.is_reversed = FALSE
         AND (p.created_at AT TIME ZONE 'Africa/Accra')::date = (NOW() AT TIME ZONE 'Africa/Accra')::date
       GROUP BY o.welfare_due_id, o.program_levy_id`
    );

    const todayDueMap = new Map();
    const todayLevyMap = new Map();
    for (const r of todayRows) {
      if (r.welfare_due_id) todayDueMap.set(r.welfare_due_id, Number(r.today_pesewas));
      if (r.program_levy_id) todayLevyMap.set(r.program_levy_id, Number(r.today_pesewas));
    }

    const formatRow = (r) => {
      const exp = Number(r.expected_pesewas);
      const col = Number(r.collected_pesewas);
      const todayP = r.kind === 'dues' ? (todayDueMap.get(r.id) || 0) : (todayLevyMap.get(r.id) || 0);
      return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        category: r.category,
        createdAt: r.created_at,
        startDate: r.start_date,
        startTime: r.start_time || '08:00',
        deadline: r.payment_deadline,
        deadlineTime: r.deadline_time || '23:59',
        status: r.status,
        assignedCount: Number(r.assigned_count),
        expected: toCedis(exp),
        collected: toCedis(col),
        outstanding: toCedis(Math.max(0, exp - col)),
        collectedToday: toCedis(todayP),
        paidCount: Number(r.paid_count),
        partialCount: Number(r.partial_count),
        unpaidCount: Number(r.unpaid_count),
        overdueCount: Number(r.overdue_count),
        percentage: exp > 0 ? Math.round((col / exp) * 100) : 0,
      };
    };

    const dues = duesRows.map(formatRow);
    const levies = levyRows.map(formatRow);
    const all = [...dues, ...levies].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const sumCat = (list) => ({
      expected: Number(list.reduce((s, x) => s + x.expected, 0).toFixed(2)),
      collected: Number(list.reduce((s, x) => s + x.collected, 0).toFixed(2)),
      outstanding: Number(list.reduce((s, x) => s + x.outstanding, 0).toFixed(2)),
    });

    res.json({
      categories: {
        welfareDues: sumCat(dues),
        programLevies: sumCat(levies),
      },
      collections: all,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

const express = require('express');
const { getPool } = require('../db');
const { authenticate, requireStaff } = require('../middleware/auth');
const { toCedis } = require('../utils/currency');

const router = express.Router();

// Executive Dashboard Summary + Member Payment Table
router.get('/executive-summary', authenticate, requireStaff, async (req, res, next) => {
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

// Reports endpoint
router.get('/summary', authenticate, requireStaff, async (req, res, next) => {
  try {
    const db = getPool();
    const { rows: duesAgg } = await db.query(
      `SELECT COALESCE(SUM(amount_due_pesewas), 0) AS due_pesewas,
              COALESCE(SUM(amount_paid_pesewas), 0) AS paid_pesewas
       FROM member_obligations WHERE obligation_type = 'welfare_due'`
    );
    const { rows: levyAgg } = await db.query(
      `SELECT COALESCE(SUM(amount_due_pesewas), 0) AS due_pesewas,
              COALESCE(SUM(amount_paid_pesewas), 0) AS paid_pesewas
       FROM member_obligations WHERE obligation_type = 'program_levy'`
    );

    const welfareCollected = Number(duesAgg[0].paid_pesewas);
    const levyCollected = Number(levyAgg[0].paid_pesewas);
    const totalOutstanding =
      Math.max(0, Number(duesAgg[0].due_pesewas) - welfareCollected) +
      Math.max(0, Number(levyAgg[0].due_pesewas) - levyCollected);

    res.json({
      welfareDuesCollected: toCedis(welfareCollected),
      programLeviesCollected: toCedis(levyCollected),
      totalOutstanding: toCedis(totalOutstanding),
    });
  } catch (err) {
    next(err);
  }
});

// CSV Export of member payment report
router.get('/export-csv', authenticate, requireStaff, async (req, res, next) => {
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

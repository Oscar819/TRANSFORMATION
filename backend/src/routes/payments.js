const express = require('express');
const crypto = require('crypto');
const { getPool, withTransaction } = require('../db');
const { authenticate, requireStaff } = require('../middleware/auth');
const { toPesewas, toCedis, formatGhc } = require('../utils/currency');
const { logAudit } = require('../utils/audit');

const router = express.Router();

function computeObligationStatus(duePesewas, paidPesewas, dueDate) {
  if (paidPesewas >= duePesewas) {
    return new Date(dueDate) > new Date() ? 'Paid Ahead' : 'Paid';
  }
  if (paidPesewas > 0) return 'Partially Paid';
  if (new Date(dueDate) < new Date(new Date().toISOString().slice(0, 10))) {
    return 'Overdue';
  }
  return 'Unpaid';
}

function generateTransactionRef() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `TAW-PAY-${datePart}-${rand}`;
}

// List recent payments with search & filters (Staff only)
router.get('/', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { search = '', category = '', method = '', status = '' } = req.query;
    const params = [];
    const where = [];
    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      where.push(`(m.full_name ILIKE $${idx} OR m.member_number ILIKE $${idx} OR p.transaction_ref ILIKE $${idx})`);
    }
    if (category) {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
    if (method) {
      params.push(method);
      where.push(`p.payment_method = $${params.length}`);
    }
    if (status === 'Completed') where.push(`p.is_reversed = FALSE`);
    if (status === 'Reversed') where.push(`p.is_reversed = TRUE`);

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await getPool().query(
      `SELECT p.*, m.member_number, m.full_name, u.full_name AS recorded_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.recorded_by
       ${whereClause}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT 200`,
      params
    );
    res.json({
      payments: rows.map((p) => ({ ...p, amount: toCedis(p.amount_pesewas) })),
    });
  } catch (err) {
    next(err);
  }
});

// Get single payment details + allocations + advance credit (Staff only)
router.get('/:id', authenticate, requireStaff, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: payRows } = await getPool().query(
      `SELECT p.*, m.member_number, m.full_name, u.full_name AS recorded_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.id = $1`,
      [id]
    );
    if (payRows.length === 0) return res.status(404).json({ error: 'Payment not found' });
    const payment = payRows[0];

    const { rows: allocs } = await getPool().query(
      `SELECT a.allocated_pesewas, o.title, o.obligation_type, o.due_date
       FROM payment_allocations a
       JOIN member_obligations o ON o.id = a.obligation_id
       WHERE a.payment_id = $1`,
      [id]
    );
    const { rows: credits } = await getPool().query(
      `SELECT amount_pesewas, remaining_pesewas FROM advance_credits WHERE source_payment_id = $1`,
      [id]
    );

    res.json({
      payment: { ...payment, amount: toCedis(payment.amount_pesewas) },
      allocations: allocs.map((a) => ({ ...a, allocated: toCedis(a.allocated_pesewas) })),
      advanceCredit: credits.length ? toCedis(credits[0].amount_pesewas) : 0,
    });
  } catch (err) {
    next(err);
  }
});

// Member self-payment (General Member, Executive, or Super Admin paying their own obligation)
router.post('/member-pay', authenticate, async (req, res, next) => {
  try {
    const memberId = req.auth.kind === 'member' ? req.auth.id : req.auth.memberId;
    if (!memberId) {
      return res.status(403).json({ error: 'No member record linked to this account' });
    }
    const { obligationId = null, amount, paymentMethod = 'Mobile Money', externalReference = '' } = req.body;
    if (!amount) return res.status(400).json({ error: 'Amount is required' });

    const amountPesewas = toPesewas(amount);
    if (amountPesewas <= 0) return res.status(400).json({ error: 'Amount must be greater than 0' });

    const result = await withTransaction(async (client) => {
      const transactionRef = generateTransactionRef();
      const { rows: payRows } = await client.query(
        `INSERT INTO payments
          (transaction_ref, member_id, category, amount_pesewas, payment_date, payment_method, external_reference, notes)
         VALUES ($1, $2, 'general', $3, CURRENT_DATE, $4, $5, 'Member self-service payment')
         RETURNING *`,
        [transactionRef, memberId, amountPesewas, paymentMethod, externalReference.trim() || null]
      );
      const payment = payRows[0];

      let remainingPesewas = amountPesewas;
      if (obligationId) {
        const { rows: obRows } = await client.query(
          `SELECT * FROM member_obligations WHERE id = $1 AND member_id = $2`,
          [obligationId, memberId]
        );
        if (obRows.length > 0) {
          const ob = obRows[0];
          const owed = Number(ob.amount_due_pesewas) - Number(ob.amount_paid_pesewas);
          if (owed > 0) {
            const alloc = Math.min(remainingPesewas, owed);
            const newPaid = Number(ob.amount_paid_pesewas) + alloc;
            const newStatus = computeObligationStatus(Number(ob.amount_due_pesewas), newPaid, ob.due_date);
            await client.query(
              `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
              [newPaid, newStatus, ob.id]
            );
            await client.query(
              `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, $3)`,
              [payment.id, ob.id, alloc]
            );
            remainingPesewas -= alloc;
          }
        }
      }

      if (remainingPesewas > 0) {
        const { rows: openObs } = await client.query(
          `SELECT * FROM member_obligations
           WHERE member_id = $1 AND amount_paid_pesewas < amount_due_pesewas
           ORDER BY due_date ASC, id ASC`,
          [memberId]
        );
        for (const ob of openObs) {
          if (remainingPesewas <= 0) break;
          const owed = Number(ob.amount_due_pesewas) - Number(ob.amount_paid_pesewas);
          const alloc = Math.min(remainingPesewas, owed);
          const newPaid = Number(ob.amount_paid_pesewas) + alloc;
          const newStatus = computeObligationStatus(Number(ob.amount_due_pesewas), newPaid, ob.due_date);
          await client.query(
            `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
            [newPaid, newStatus, ob.id]
          );
          await client.query(
            `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, $3)`,
            [payment.id, ob.id, alloc]
          );
          remainingPesewas -= alloc;
        }
      }

      if (remainingPesewas > 0) {
        await client.query(
          `INSERT INTO advance_credits (member_id, source_payment_id, amount_pesewas, remaining_pesewas, notes)
           VALUES ($1, $2, $3, $3, $4)`,
          [memberId, payment.id, remainingPesewas, `Advance credit from ${payment.transaction_ref}`]
        );
      }

      await logAudit(
        {
          actorType: req.auth.kind === 'member' ? 'member' : 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'PAYMENT_RECORDED',
          targetType: 'payment',
          targetId: payment.transaction_ref,
          description: `Member ${req.auth.memberNumber || req.auth.username} paid ${formatGhc(amountPesewas)} via ${paymentMethod}`,
        },
        client
      );

      return { payment, advanceCreditPesewas: remainingPesewas };
    });

    res.status(201).json({
      payment: { ...result.payment, amount: toCedis(result.payment.amount_pesewas) },
      advanceCredit: toCedis(result.advanceCreditPesewas),
    });
  } catch (err) {
    next(err);
  }
});

// Record manual payment + allocate to obligations + track advance credit
router.post('/', authenticate, requireStaff, async (req, res, next) => {
  try {
    const {
      memberId,
      category = 'general',
      obligationId = null,
      amount,
      paymentDate,
      paymentMethod = 'Mobile Money',
      externalReference = '',
      notes = '',
      idempotencyKey = null,
    } = req.body;

    if (!memberId || !amount || !paymentDate) {
      return res.status(400).json({ error: 'Member, amount, and payment date are required' });
    }

    const amountPesewas = toPesewas(amount);
    if (amountPesewas <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than 0' });
    }

    const result = await withTransaction(async (client) => {
      if (idempotencyKey) {
        const { rows: dup } = await client.query(
          `SELECT id, transaction_ref FROM payments WHERE idempotency_key = $1`,
          [idempotencyKey]
        );
        if (dup.length > 0) {
          throw Object.assign(
            new Error(`Duplicate payment prevented (ref: ${dup[0].transaction_ref})`),
            { status: 409 }
          );
        }
      }

      const { rows: memberRows } = await client.query(
        `SELECT id, member_number, full_name FROM members WHERE id = $1`,
        [memberId]
      );
      if (memberRows.length === 0) {
        throw Object.assign(new Error('Member not found'), { status: 404 });
      }
      const member = memberRows[0];

      const transactionRef = generateTransactionRef();
      const { rows: payRows } = await client.query(
        `INSERT INTO payments
          (transaction_ref, member_id, category, amount_pesewas, payment_date, payment_method, external_reference, notes, idempotency_key, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          transactionRef,
          member.id,
          category,
          amountPesewas,
          paymentDate,
          paymentMethod,
          externalReference.trim() || null,
          notes.trim() || null,
          idempotencyKey || null,
          req.auth.id,
        ]
      );
      const payment = payRows[0];

      let remainingPesewas = amountPesewas;

      // 1. If a specific obligationId was chosen, allocate to it first
      if (obligationId) {
        const { rows: obRows } = await client.query(
          `SELECT * FROM member_obligations WHERE id = $1 AND member_id = $2`,
          [obligationId, member.id]
        );
        if (obRows.length > 0) {
          const ob = obRows[0];
          const owed = Number(ob.amount_due_pesewas) - Number(ob.amount_paid_pesewas);
          if (owed > 0) {
            const alloc = Math.min(remainingPesewas, owed);
            const newPaid = Number(ob.amount_paid_pesewas) + alloc;
            const newStatus = computeObligationStatus(
              Number(ob.amount_due_pesewas),
              newPaid,
              ob.due_date
            );
            await client.query(
              `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
              [newPaid, newStatus, ob.id]
            );
            await client.query(
              `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, $3)`,
              [payment.id, ob.id, alloc]
            );
            remainingPesewas -= alloc;
          }
        }
      }

      // 2. Allocate any remaining amount to oldest unpaid/partial obligations
      if (remainingPesewas > 0) {
        const { rows: openObs } = await client.query(
          `SELECT * FROM member_obligations
           WHERE member_id = $1 AND amount_paid_pesewas < amount_due_pesewas
           ORDER BY due_date ASC, id ASC`,
          [member.id]
        );
        for (const ob of openObs) {
          if (remainingPesewas <= 0) break;
          const owed = Number(ob.amount_due_pesewas) - Number(ob.amount_paid_pesewas);
          const alloc = Math.min(remainingPesewas, owed);
          const newPaid = Number(ob.amount_paid_pesewas) + alloc;
          const newStatus = computeObligationStatus(
            Number(ob.amount_due_pesewas),
            newPaid,
            ob.due_date
          );
          await client.query(
            `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
            [newPaid, newStatus, ob.id]
          );
          await client.query(
            `INSERT INTO payment_allocations (payment_id, obligation_id, allocated_pesewas) VALUES ($1, $2, $3)`,
            [payment.id, ob.id, alloc]
          );
          remainingPesewas -= alloc;
        }
      }

      // 3. Any surplus becomes Advance Credit
      if (remainingPesewas > 0) {
        await client.query(
          `INSERT INTO advance_credits (member_id, source_payment_id, amount_pesewas, remaining_pesewas, notes)
           VALUES ($1, $2, $3, $3, $4)`,
          [
            member.id,
            payment.id,
            remainingPesewas,
            `Advance credit from payment ${payment.transaction_ref}`,
          ]
        );
      }

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'PAYMENT_RECORDED',
          targetType: 'payment',
          targetId: payment.transaction_ref,
          description: `Recorded ${formatGhc(amountPesewas)} payment (${paymentMethod}) for ${member.full_name} (${member.member_number})`,
          newValue: {
            transactionRef: payment.transaction_ref,
            amountPesewas,
            advanceCreditPesewas: remainingPesewas,
          },
        },
        client
      );

      return { payment, advanceCreditPesewas: remainingPesewas };
    });

    res.status(201).json({
      payment: { ...result.payment, amount: toCedis(result.payment.amount_pesewas) },
      advanceCredit: toCedis(result.advanceCreditPesewas),
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Controlled payment reversal (never deletes original record)
router.post('/:id/reverse', authenticate, requireStaff, async (req, res, next) => {
  try {
    const paymentId = parseInt(req.params.id, 10);
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'A reversal reason is required' });
    }

    const reversed = await withTransaction(async (client) => {
      const { rows: payRows } = await client.query(`SELECT * FROM payments WHERE id = $1`, [paymentId]);
      if (payRows.length === 0) {
        throw Object.assign(new Error('Payment not found'), { status: 404 });
      }
      const payment = payRows[0];
      if (payment.is_reversed) {
        throw Object.assign(new Error('Payment is already reversed'), { status: 400 });
      }

      // Roll back allocations
      const { rows: allocs } = await client.query(
        `SELECT * FROM payment_allocations WHERE payment_id = $1`,
        [payment.id]
      );
      for (const a of allocs) {
        const { rows: obRows } = await client.query(
          `SELECT * FROM member_obligations WHERE id = $1`,
          [a.obligation_id]
        );
        if (obRows.length > 0) {
          const ob = obRows[0];
          const newPaid = Math.max(0, Number(ob.amount_paid_pesewas) - Number(a.allocated_pesewas));
          const newStatus = computeObligationStatus(
            Number(ob.amount_due_pesewas),
            newPaid,
            ob.due_date
          );
          await client.query(
            `UPDATE member_obligations SET amount_paid_pesewas = $1, status = $2, updated_at = NOW() WHERE id = $3`,
            [newPaid, newStatus, ob.id]
          );
        }
      }

      // Zero out any remaining advance credit from this payment
      await client.query(
        `UPDATE advance_credits SET remaining_pesewas = 0, updated_at = NOW() WHERE source_payment_id = $1`,
        [payment.id]
      );

      const { rows: updated } = await client.query(
        `UPDATE payments
         SET is_reversed = TRUE, reversed_at = NOW(), reversed_by = $1, reversal_reason = $2
         WHERE id = $3
         RETURNING *`,
        [req.auth.id, reason.trim(), payment.id]
      );

      await logAudit(
        {
          actorType: 'user',
          actorId: req.auth.id,
          actorName: req.auth.fullName,
          actionType: 'PAYMENT_REVERSED',
          targetType: 'payment',
          targetId: payment.transaction_ref,
          description: `Reversed payment ${payment.transaction_ref} (${formatGhc(payment.amount_pesewas)}). Reason: ${reason.trim()}`,
          previousValue: { isReversed: false },
          newValue: { isReversed: true, reason: reason.trim() },
        },
        client
      );

      return updated[0];
    });

    res.json({ payment: { ...reversed, amount: toCedis(reversed.amount_pesewas) } });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

module.exports = router;

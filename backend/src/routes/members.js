const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getPool, withTransaction } = require('../db');
const { authenticate, requireStaff } = require('../middleware/auth');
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

// Get current member's own portal data (General Member)
router.get('/me/portal', authenticate, async (req, res, next) => {
  try {
    if (req.auth.kind !== 'member') {
      return res.status(403).json({ error: 'Member portal access only' });
    }
    const data = await getMemberFullProfile(req.auth.id);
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
    `SELECT id, obligation_type, welfare_due_id, program_levy_id, title,
            amount_due_pesewas, amount_paid_pesewas, due_date, status, created_at
     FROM member_obligations
     WHERE member_id = $1
     ORDER BY due_date ASC, id ASC`,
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
    `SELECT COALESCE(SUM(remaining_pesewas), 0) AS total_credit_pesewas
     FROM advance_credits
     WHERE member_id = $1 AND remaining_pesewas > 0`,
    [memberId]
  );

  const totalDuePesewas = obligations.reduce((s, o) => s + Number(o.amount_due_pesewas), 0);
  const totalAllocatedPesewas = obligations.reduce((s, o) => s + Number(o.amount_paid_pesewas), 0);
  const totalPaidPesewas = payments
    .filter((p) => !p.is_reversed)
    .reduce((s, p) => s + Number(p.amount_pesewas), 0);
  const outstandingPesewas = Math.max(0, totalDuePesewas - totalAllocatedPesewas);
  const advanceCreditPesewas = Number(credits[0].total_credit_pesewas || 0);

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
    },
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
  };
}

// List/search members (Staff only)
router.get('/', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { search = '', status = '' } = req.query;
    const params = [];
    const where = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      where.push(
        `(m.member_number ILIKE $${idx} OR m.full_name ILIKE $${idx} OR m.phone_number ILIKE $${idx})`
      );
    }
    if (status && ['Active', 'Inactive'].includes(status)) {
      params.push(status);
      where.push(`m.status = $${params.length}`);
    }

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await getPool().query(
      `SELECT m.id, m.member_number, m.full_name, m.phone_number, m.platform,
              m.date_registered, m.status
       FROM members m
       ${whereClause}
       ORDER BY m.id ASC`,
      params
    );

    res.json({ members: rows });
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

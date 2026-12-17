const express = require('express');
const { getPool } = require('../db');
const { authenticate, requireStaff, requireRole } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');

const router = express.Router();

// List simulated SMS logs
router.get('/sms/logs', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT s.*, m.member_number, m.full_name
       FROM sms_logs s
       LEFT JOIN members m ON m.id = s.member_id
       ORDER BY s.created_at DESC
       LIMIT 200`
    );
    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

// Simulate sending SMS to one or all active members
router.post('/sms/send', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { memberId = null, notificationType, message } = req.body;
    if (!notificationType || !message) {
      return res.status(400).json({ error: 'Notification type and message are required' });
    }

    const db = getPool();
    let recipients = [];
    if (memberId) {
      const { rows } = await db.query(
        `SELECT id, full_name, phone_number FROM members WHERE id = $1`,
        [memberId]
      );
      recipients = rows;
    } else {
      const { rows } = await db.query(
        `SELECT id, full_name, phone_number FROM members WHERE status = 'Active'`
      );
      recipients = rows;
    }

    if (recipients.length === 0) {
      return res.status(404).json({ error: 'No matching recipients found' });
    }

    for (const r of recipients) {
      const personalized = message.replace(/\[Member Name\]/g, r.full_name);
      await db.query(
        `INSERT INTO sms_logs (member_id, phone_number, sender_id, notification_type, message, delivery_status, sent_by)
         VALUES ($1, $2, 'TAWELFARE', $3, $4, 'Simulated', $5)`,
        [r.id, r.phone_number, notificationType, personalized, req.auth.id]
      );
    }

    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'SMS_SIMULATED',
      targetType: 'sms',
      targetId: notificationType,
      description: `Simulated "${notificationType}" SMS to ${recipients.length} member(s)`,
    });

    res.status(201).json({
      sentCount: recipients.length,
      deliveryStatus: 'Simulated',
      senderId: 'TAWELFARE',
    });
  } catch (err) {
    next(err);
  }
});

// Read-only Audit Logs (Staff only, no delete endpoint)
router.get('/audit-logs', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200`
    );
    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

// Super Admin: SMS Settings
router.get('/sms/settings', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const { rows } = await getPool().query(`SELECT * FROM sms_settings LIMIT 1`);
    res.json({ settings: rows[0] || { sender_id: 'TAWELFARE', provider_name: 'Simulated', is_enabled: true } });
  } catch (err) {
    next(err);
  }
});

// Announcements (Members see published; Staff can publish)
router.get('/announcements', authenticate, async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT id, title, message, category, created_at
       FROM announcements
       WHERE is_published = TRUE
       ORDER BY created_at DESC
       LIMIT 10`
    );
    res.json({ announcements: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/announcements', authenticate, requireStaff, async (req, res, next) => {
  try {
    const { title, message, category = 'General' } = req.body;
    if (!title || !message) {
      return res.status(400).json({ error: 'Title and message are required' });
    }
    const { rows } = await getPool().query(
      `INSERT INTO announcements (title, message, category, is_published, created_by)
       VALUES ($1, $2, $3, TRUE, $4) RETURNING *`,
      [title.trim(), message.trim(), category.trim(), req.auth.id]
    );
    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'ANNOUNCEMENT_PUBLISHED',
      targetType: 'announcement',
      targetId: rows[0].id,
      description: `Published announcement "${rows[0].title}"`,
    });
    res.status(201).json({ announcement: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

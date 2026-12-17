const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { getPool } = require('../db');
const { signToken, authenticate, requireRole } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

// Staff login (Super Admin / Executive)
router.post('/staff/login', authLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const { rows } = await getPool().query(
      `SELECT u.id, u.username, u.full_name, u.email, u.password_hash, u.is_active, u.position, u.member_id, u.permissions, r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.username) = LOWER($1)`,
      [username.trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({ error: 'Account is deactivated' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const perms = user.role_name === 'Super Admin'
      ? ['*']
      : (Array.isArray(user.permissions) ? user.permissions : []);

    const token = signToken({
      kind: 'staff',
      id: user.id,
      memberId: user.member_id,
      username: user.username,
      fullName: user.full_name,
      role: user.role_name,
      position: user.position || user.role_name,
      permissions: perms,
    });

    await logAudit({
      actorType: 'user',
      actorId: user.id,
      actorName: user.full_name,
      actionType: 'EXECUTIVE_LOGIN',
      targetType: 'user',
      targetId: user.id,
      description: `${user.role_name} "${user.username}" logged in`,
    });

    res.json({
      token,
      user: {
        kind: 'staff',
        id: user.id,
        memberId: user.member_id,
        username: user.username,
        fullName: user.full_name,
        email: user.email,
        role: user.role_name,
        position: user.position || user.role_name,
        permissions: perms,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Member Login Option A: Request Simulated OTP
router.post('/member/otp/request', authLimiter, async (req, res, next) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const normalized = phoneNumber.trim();
    const { rows } = await getPool().query(
      `SELECT id, member_number, full_name, phone_number, status
       FROM members WHERE phone_number = $1`,
      [normalized]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'No member found with that phone number' });
    }

    const member = rows[0];
    if (member.status === 'Pending Approval') {
      return res.status(403).json({ error: 'Your registration is pending executive approval.' });
    }
    if (member.status !== 'Active') {
      return res.status(403).json({ error: 'Member account is inactive. Contact an executive.' });
    }

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await bcrypt.hash(otpCode, 8);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await getPool().query(
      `INSERT INTO otp_codes (phone_number, code_hash, expires_at) VALUES ($1, $2, $3)`,
      [normalized, codeHash, expiresAt]
    );

    // Log simulated SMS
    await getPool().query(
      `INSERT INTO sms_logs (member_id, phone_number, sender_id, notification_type, message, delivery_status)
       VALUES ($1, $2, 'TAWELFARE', 'OTP Verification', $3, 'Simulated')`,
      [
        member.id,
        normalized,
        `Your Transformation Ashanti Welfare verification code is ${otpCode}. Valid for 10 minutes.`,
      ]
    );

    res.json({
      message: 'Simulated OTP generated. (No real SMS provider is connected in this prototype.)',
      simulatedOtp: otpCode,
      expiresInMinutes: 10,
    });
  } catch (err) {
    next(err);
  }
});

// Member Login Option A: Verify OTP
router.post('/member/otp/verify', authLimiter, async (req, res, next) => {
  try {
    const { phoneNumber, otp } = req.body;
    if (!phoneNumber || !otp) {
      return res.status(400).json({ error: 'Phone number and OTP are required' });
    }

    const normalized = phoneNumber.trim();
    const { rows: otpRows } = await getPool().query(
      `SELECT id, code_hash, expires_at, used
       FROM otp_codes
       WHERE phone_number = $1 AND used = FALSE
       ORDER BY created_at DESC
       LIMIT 1`,
      [normalized]
    );

    if (otpRows.length === 0) {
      return res.status(401).json({ error: 'No active OTP found. Request a new code.' });
    }

    const record = otpRows[0];
    if (new Date(record.expires_at) < new Date()) {
      return res.status(401).json({ error: 'OTP has expired. Request a new code.' });
    }

    const valid = await bcrypt.compare(String(otp).trim(), record.code_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid verification code' });
    }

    await getPool().query(`UPDATE otp_codes SET used = TRUE WHERE id = $1`, [record.id]);

    const { rows: memberRows } = await getPool().query(
      `SELECT id, member_number, full_name, phone_number, status FROM members WHERE phone_number = $1`,
      [normalized]
    );
    const member = memberRows[0];

    const token = signToken({
      kind: 'member',
      id: member.id,
      memberNumber: member.member_number,
      fullName: member.full_name,
      role: 'General Member',
    });

    res.json({
      token,
      user: {
        kind: 'member',
        id: member.id,
        memberNumber: member.member_number,
        fullName: member.full_name,
        phoneNumber: member.phone_number,
        role: 'General Member',
      },
    });
  } catch (err) {
    next(err);
  }
});

// Member Login Option B: Unique Member Number + PIN
router.post('/member/pin-login', authLimiter, async (req, res, next) => {
  try {
    const { memberNumber, pin } = req.body;
    if (!memberNumber || !pin) {
      return res.status(400).json({ error: 'Member number and PIN are required' });
    }

    const { rows } = await getPool().query(
      `SELECT id, member_number, full_name, phone_number, status, pin_hash
       FROM members WHERE UPPER(member_number) = UPPER($1)`,
      [memberNumber.trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid member number or PIN' });
    }

    const member = rows[0];
    if (member.status === 'Pending Approval') {
      return res.status(403).json({ error: 'Your registration is pending executive approval.' });
    }
    if (member.status !== 'Active') {
      return res.status(403).json({ error: 'Member account is inactive. Contact an executive.' });
    }

    const valid = await bcrypt.compare(String(pin).trim(), member.pin_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid member number or PIN' });
    }

    const token = signToken({
      kind: 'member',
      id: member.id,
      memberNumber: member.member_number,
      fullName: member.full_name,
      role: 'General Member',
    });

    res.json({
      token,
      user: {
        kind: 'member',
        id: member.id,
        memberNumber: member.member_number,
        fullName: member.full_name,
        phoneNumber: member.phone_number,
        role: 'General Member',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    if (req.auth.kind === 'staff') {
      const { rows } = await getPool().query(
        `SELECT u.id, u.username, u.full_name, u.email, u.position, u.permissions, u.member_id, r.name AS role
         FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
        [req.auth.id]
      );
      if (rows.length > 0) {
        const u = rows[0];
        const perms = u.role === 'Super Admin' ? ['*'] : (Array.isArray(u.permissions) ? u.permissions : []);
        return res.json({
          user: {
            kind: 'staff',
            id: u.id,
            memberId: u.member_id,
            username: u.username,
            fullName: u.full_name,
            email: u.email,
            role: u.role,
            position: u.position || u.role,
            permissions: perms,
          },
        });
      }
    }
    res.json({ user: req.auth });
  } catch (err) {
    next(err);
  }
});

// Super Admin: List all staff/executives
router.get('/staff', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const { rows } = await getPool().query(
      `SELECT u.id, u.username, u.full_name, u.email, u.position, u.permissions, u.is_active,
              r.name AS role, m.member_number
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN members m ON m.id = u.member_id
       WHERE r.name != 'Super Admin'
       ORDER BY u.id ASC`
    );
    res.json({ staff: rows });
  } catch (err) {
    next(err);
  }
});

const VALID_EXEC_POSITIONS = [
  'Chairman',
  'Vice Chairman',
  'General Secretary',
  'Treasurer',
  'Financial Secretary',
  'Organizer',
  'Executive',
];

// Super Admin: Assign/update executive position (never Super Admin)
router.patch('/staff/:id/position', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { position } = req.body;
    if (!position || !VALID_EXEC_POSITIONS.includes(position.trim())) {
      return res.status(400).json({ error: 'Invalid executive position' });
    }
    const { rows: target } = await getPool().query(
      `SELECT u.id, u.position, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [staffId]
    );
    if (target.length === 0) return res.status(404).json({ error: 'Executive not found' });
    if (target[0].role === 'Super Admin') {
      return res.status(403).json({ error: 'Cannot modify Super Admin role through executive management' });
    }

    const { rows } = await getPool().query(
      `UPDATE users SET position = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, username, full_name, position`,
      [position.trim(), staffId]
    );

    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'EXECUTIVE_POSITION_UPDATED',
      targetType: 'user',
      targetId: rows[0].username,
      description: `Assigned position "${rows[0].position}" to ${rows[0].full_name}`,
      previousValue: { position: target[0].position },
      newValue: { position: rows[0].position },
    });

    res.json({ staff: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Super Admin: Revoke or Restore Executive Workspace access
router.patch('/staff/:id/access', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { isActive } = req.body;
    const { rows } = await getPool().query(
      `UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, username, full_name, is_active`,
      [Boolean(isActive), staffId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Executive not found' });
    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: isActive ? 'EXECUTIVE_ACCESS_RESTORED' : 'EXECUTIVE_ACCESS_REVOKED',
      targetType: 'user',
      targetId: rows[0].username,
      description: `${isActive ? 'Restored' : 'Revoked'} Executive Workspace access for ${rows[0].full_name}`,
    });
    res.json({ staff: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Super Admin: Grant/revoke explicit permissions for an Executive
router.patch('/staff/:id/permissions', authenticate, requireRole('Super Admin'), async (req, res, next) => {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { permissions } = req.body;
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ error: 'Permissions must be an array' });
    }
    const { rows } = await getPool().query(
      `UPDATE users SET permissions = $1::jsonb, updated_at = NOW() WHERE id = $2
       RETURNING id, username, full_name, permissions`,
      [JSON.stringify(permissions), staffId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Staff user not found' });

    await logAudit({
      actorType: 'user',
      actorId: req.auth.id,
      actorName: req.auth.fullName,
      actionType: 'EXECUTIVE_PERMISSIONS_UPDATED',
      targetType: 'user',
      targetId: rows[0].username,
      description: `Updated permissions for ${rows[0].full_name}: ${permissions.join(', ') || 'None'}`,
      newValue: { permissions },
    });

    res.json({ staff: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

const jwt = require('jsonwebtoken');
const { getPool } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'taw-dev-secret-change-in-production-108';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });
}

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.auth = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

function requireStaff(req, res, next) {
  if (!req.auth || req.auth.kind !== 'staff') {
    return res.status(403).json({ error: 'Executive or Super Admin access required' });
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth || !allowedRoles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    next();
  };
}

function requirePermission(permissionCode) {
  return async (req, res, next) => {
    if (!req.auth || req.auth.kind !== 'staff') {
      return res.status(403).json({ error: 'Staff access required' });
    }
    if (req.auth.role === 'Super Admin') {
      return next();
    }
    try {
      const { rows } = await getPool().query(
        `SELECT permissions FROM users WHERE id = $1`,
        [req.auth.id]
      );
      const perms = Array.isArray(rows[0]?.permissions) ? rows[0].permissions : [];
      if (!perms.includes(permissionCode)) {
        return res.status(403).json({ error: `Permission denied: ${permissionCode} required` });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = {
  signToken,
  authenticate,
  requireStaff,
  requireRole,
  requirePermission,
};

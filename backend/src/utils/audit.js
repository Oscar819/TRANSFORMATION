const { getPool } = require('../db');

async function logAudit(
  {
    actorType = 'system',
    actorId = null,
    actorName = 'System',
    actionType,
    targetType = null,
    targetId = null,
    description,
    previousValue = null,
    newValue = null,
  },
  client = null
) {
  const db = client || getPool();
  await db.query(
    `INSERT INTO audit_logs
      (actor_type, actor_id, actor_name, action_type, target_type, target_id, description, previous_value, new_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actorType,
      actorId,
      actorName,
      actionType,
      targetType,
      targetId !== null && targetId !== undefined ? String(targetId) : null,
      description,
      previousValue ? JSON.stringify(previousValue) : null,
      newValue ? JSON.stringify(newValue) : null,
    ]
  );
}

module.exports = { logAudit };

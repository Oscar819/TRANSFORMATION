require('dotenv').config();
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

function genCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[bytes[i] % chars.length];
  return `TAW-${code}`;
}

(async () => {
  const { rows } = await pool.query(
    "SELECT id, member_number, full_name FROM members WHERE member_number LIKE 'TAW-00%' ORDER BY id ASC"
  );
  for (const r of rows) {
    let next = genCode();
    while ((await pool.query('SELECT 1 FROM members WHERE member_number = $1', [next])).rows.length > 0) {
      next = genCode();
    }
    await pool.query('UPDATE members SET member_number = $1 WHERE id = $2', [next, r.id]);
    if (r.id === 1) console.log('FIRST_MEMBER:', next, r.full_name);
  }
  console.log('Updated count:', rows.length);
  await pool.end();
})();

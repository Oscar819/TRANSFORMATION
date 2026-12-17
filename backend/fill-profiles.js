require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

(async () => {
  const { rows: members } = await pool.query(`SELECT id, full_name FROM members ORDER BY id ASC`);
  const spouseFirst = ['Kwaku', 'Akua', 'Yaw', 'Abena', 'Kofi', 'Adwoa', 'Kwame', 'Afia', 'Kojo', 'Ama'];

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const cleanName = m.full_name.replace(/\s*\(.*?\)\s*/g, '').trim();
    const parts = cleanName.split(' ');
    const surname = parts[parts.length - 1] || 'Asante';

    const father = `Mr. ${surname}`;
    const mother = `Mrs. ${surname}`;
    const spouse = i % 3 === 0 ? null : `${spouseFirst[i % spouseFirst.length]} ${surname}`;

    await pool.query(
      `UPDATE members SET fathers_name = $1, mothers_name = $2, spouses_name = $3 WHERE id = $4`,
      [father, mother, spouse, m.id]
    );

    const { rows: existingKids } = await pool.query(
      `SELECT COUNT(*) AS cnt FROM member_children WHERE member_id = $1`,
      [m.id]
    );
    if (Number(existingKids[0].cnt) === 0 && i % 2 === 0) {
      await pool.query(
        `INSERT INTO member_children (member_id, child_name, child_age) VALUES ($1, $2, $3), ($1, $4, $5)`,
        [m.id, `${parts[0]} ${surname} Jr.`, 6 + (i % 10), `Akosua ${surname}`, 3 + (i % 7)]
      );
    }
  }
  console.log('Updated family details for', members.length, 'members.');
  await pool.end();
})();

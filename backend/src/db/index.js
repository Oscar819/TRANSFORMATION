const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { newDb } = require('pg-mem');

let pool = null;
let isMemoryDb = false;

async function initDb() {
  if (pool) return pool;

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

  if (process.env.DATABASE_URL) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes('neon.tech')
        ? { rejectUnauthorized: false }
        : undefined,
    });
    await pool.query(schemaSql);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar_url TEXT;`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_fee_pesewas BIGINT NOT NULL DEFAULT 2000;`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_payment_method VARCHAR(30);`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_payment_ref VARCHAR(100);`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS approved_by VARCHAR(150);`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS rejected_by VARCHAR(150);`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;`);
    await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS rejection_reason TEXT;`);
    await pool.query(`ALTER TABLE welfare_dues ADD COLUMN IF NOT EXISTS start_date DATE;`);
    await pool.query(`ALTER TABLE welfare_dues ADD COLUMN IF NOT EXISTS start_time VARCHAR(10) DEFAULT '08:00';`);
    await pool.query(`ALTER TABLE welfare_dues ADD COLUMN IF NOT EXISTS deadline_time VARCHAR(10) DEFAULT '23:59';`);
    await pool.query(`ALTER TABLE welfare_dues ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'Active';`);
    await pool.query(`ALTER TABLE program_levies ADD COLUMN IF NOT EXISTS start_date DATE;`);
    await pool.query(`ALTER TABLE program_levies ADD COLUMN IF NOT EXISTS start_time VARCHAR(10) DEFAULT '08:00';`);
    await pool.query(`ALTER TABLE program_levies ADD COLUMN IF NOT EXISTS deadline_time VARCHAR(10) DEFAULT '23:59';`);
    await pool.query(`ALTER TABLE program_levies ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'Active';`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS position VARCHAR(80) DEFAULT 'Executive';`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS member_id INTEGER REFERENCES members(id);`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb;`);
    // Link staff users to their corresponding member record by name/phone if not yet linked
    await pool.query(`
      UPDATE users u
      SET member_id = m.id
      FROM members m
      WHERE u.member_id IS NULL
        AND (LOWER(m.full_name) LIKE LOWER(u.full_name) || '%')
    `);
    await pool.query(`ALTER TABLE members DROP CONSTRAINT IF EXISTS members_status_check;`);
    await pool.query(`ALTER TABLE members ADD CONSTRAINT members_status_check CHECK (status IN ('Active', 'Inactive', 'Pending Approval', 'Rejected', 'Archived'));`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS member_edit_requests (
        id SERIAL PRIMARY KEY,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        requested_by INTEGER NOT NULL REFERENCES users(id),
        requested_by_name VARCHAR(150) NOT NULL,
        original_values JSONB NOT NULL,
        proposed_values JSONB NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        reviewed_by INTEGER REFERENCES users(id),
        reviewed_by_name VARCHAR(150),
        reviewed_at TIMESTAMPTZ,
        rejection_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(`ALTER TABLE member_obligations DROP CONSTRAINT IF EXISTS member_obligations_obligation_type_check;`);
    await pool.query(`ALTER TABLE member_obligations ADD CONSTRAINT member_obligations_obligation_type_check CHECK (obligation_type IN ('welfare_due', 'program_levy', 'registration_fee'));`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        message TEXT NOT NULL,
        category VARCHAR(60) DEFAULT 'General',
        is_published BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    const { rows: annCnt } = await pool.query(`SELECT COUNT(*) AS cnt FROM announcements`);
    if (Number(annCnt[0].cnt) === 0) {
      await pool.query(
        `INSERT INTO announcements (title, message, category, is_published) VALUES
         ('Upcoming Welfare Meeting — 28 Dec 2026', 'All members are invited to the end-of-year welfare meeting at 2:00 PM.', 'Meeting', TRUE),
         ('Monthly Welfare Dues Reminder', 'Please clear your December 2026 welfare dues before the deadline.', 'Reminder', TRUE)`
      );
    }
  } else {
    isMemoryDb = true;
    const mem = newDb({ autoCreateForeignKeyIndices: true });
    mem.public.none(schemaSql);
    const pgAdapter = mem.adapters.createPg();
    pool = new pgAdapter.Pool();
  }

  return pool;
}

function getPool() {
  if (!pool) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return pool;
}

async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  initDb,
  getPool,
  withTransaction,
  isUsingMemoryDb: () => isMemoryDb,
};

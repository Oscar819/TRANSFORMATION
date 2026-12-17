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
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS position VARCHAR(80) DEFAULT 'Executive';`);
    await pool.query(`ALTER TABLE members DROP CONSTRAINT IF EXISTS members_status_check;`);
    await pool.query(`ALTER TABLE members ADD CONSTRAINT members_status_check CHECK (status IN ('Active', 'Inactive', 'Pending Approval'));`);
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

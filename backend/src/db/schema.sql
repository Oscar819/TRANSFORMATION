-- Transformation Ashanti Welfare (TRANSFORMATION 108 FOUNDATION)
-- Normalized PostgreSQL Schema (Neon-compatible)
-- All monetary values use integer pesewas (BIGINT) or NUMERIC(12,2) to avoid floating-point errors.
-- Here we use BIGINT *_pesewas (1 GH₵ = 100 pesewas) for exact arithmetic.

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) UNIQUE NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) UNIQUE NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(80) UNIQUE NOT NULL,
  email VARCHAR(150) UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  position VARCHAR(80) DEFAULT 'Executive',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  member_number VARCHAR(20) UNIQUE NOT NULL, -- e.g. TAW-0001
  full_name VARCHAR(150) NOT NULL,
  phone_number VARCHAR(30) UNIQUE NOT NULL,
  platform VARCHAR(100) NOT NULL DEFAULT 'WhatsApp',
  fathers_name VARCHAR(150),
  mothers_name VARCHAR(150),
  spouses_name VARCHAR(150),
  date_registered DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(25) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Pending Approval')),
  registration_fee_pesewas BIGINT NOT NULL DEFAULT 2000,
  registration_payment_method VARCHAR(30),
  registration_payment_ref VARCHAR(100),
  avatar_url TEXT,
  pin_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_children (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  child_name VARCHAR(150) NOT NULL,
  child_age INTEGER CHECK (child_age >= 0 AND child_age <= 120)
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id SERIAL PRIMARY KEY,
  phone_number VARCHAR(30) NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS welfare_dues (
  id SERIAL PRIMARY KEY,
  title VARCHAR(150) NOT NULL,
  amount_pesewas BIGINT NOT NULL CHECK (amount_pesewas > 0),
  frequency VARCHAR(30) NOT NULL DEFAULT 'Monthly',
  payment_deadline DATE NOT NULL,
  description TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS program_levies (
  id SERIAL PRIMARY KEY,
  program_name VARCHAR(150) NOT NULL,
  description TEXT,
  total_cost_pesewas BIGINT NOT NULL CHECK (total_cost_pesewas > 0),
  applicable_member_count INTEGER NOT NULL CHECK (applicable_member_count > 0),
  base_share_pesewas BIGINT NOT NULL,
  remainder_pesewas BIGINT NOT NULL DEFAULT 0,
  payment_deadline DATE NOT NULL,
  payment_instructions TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_obligations (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  obligation_type VARCHAR(20) NOT NULL CHECK (obligation_type IN ('welfare_due', 'program_levy', 'registration_fee')),
  welfare_due_id INTEGER REFERENCES welfare_dues(id) ON DELETE CASCADE,
  program_levy_id INTEGER REFERENCES program_levies(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  amount_due_pesewas BIGINT NOT NULL CHECK (amount_due_pesewas > 0),
  amount_paid_pesewas BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_pesewas >= 0),
  due_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Unpaid' CHECK (status IN ('Unpaid', 'Partially Paid', 'Paid', 'Overdue', 'Paid Ahead')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  transaction_ref VARCHAR(50) UNIQUE NOT NULL,
  member_id INTEGER NOT NULL REFERENCES members(id),
  category VARCHAR(20) NOT NULL CHECK (category IN ('welfare_due', 'program_levy', 'general')),
  amount_pesewas BIGINT NOT NULL CHECK (amount_pesewas > 0),
  payment_date DATE NOT NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('Mobile Money', 'Cash', 'Bank Transfer', 'Other')),
  external_reference VARCHAR(100),
  notes TEXT,
  idempotency_key VARCHAR(100) UNIQUE,
  is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_at TIMESTAMPTZ,
  reversed_by INTEGER REFERENCES users(id),
  reversal_reason TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id SERIAL PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  obligation_id INTEGER NOT NULL REFERENCES member_obligations(id) ON DELETE CASCADE,
  allocated_pesewas BIGINT NOT NULL CHECK (allocated_pesewas > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS advance_credits (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  source_payment_id INTEGER REFERENCES payments(id),
  amount_pesewas BIGINT NOT NULL CHECK (amount_pesewas >= 0),
  remaining_pesewas BIGINT NOT NULL CHECK (remaining_pesewas >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sms_settings (
  id SERIAL PRIMARY KEY,
  sender_id VARCHAR(20) NOT NULL DEFAULT 'TAWELFARE',
  provider_name VARCHAR(50) NOT NULL DEFAULT 'Simulated',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sms_logs (
  id SERIAL PRIMARY KEY,
  member_id INTEGER REFERENCES members(id),
  phone_number VARCHAR(30) NOT NULL,
  sender_id VARCHAR(20) NOT NULL DEFAULT 'TAWELFARE',
  notification_type VARCHAR(60) NOT NULL,
  message TEXT NOT NULL,
  delivery_status VARCHAR(30) NOT NULL DEFAULT 'Simulated',
  sent_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('user', 'member', 'system')),
  actor_id INTEGER,
  actor_name VARCHAR(150) NOT NULL,
  action_type VARCHAR(80) NOT NULL,
  target_type VARCHAR(60),
  target_id VARCHAR(60),
  description TEXT NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_members_number ON members(member_number);
CREATE INDEX IF NOT EXISTS idx_members_phone ON members(phone_number);
CREATE INDEX IF NOT EXISTS idx_obligations_member ON member_obligations(member_id);
CREATE INDEX IF NOT EXISTS idx_payments_member ON payments(member_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

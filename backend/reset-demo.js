require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

function genCode(usedSet) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    const bytes = crypto.randomBytes(4);
    let c = '';
    for (let i = 0; i < 4; i++) c += chars[bytes[i] % chars.length];
    code = `TAW-${c}`;
  } while (usedSet.has(code));
  usedSet.add(code);
  return code;
}

(async () => {
  await pool.query(`
    TRUNCATE TABLE
      payment_allocations,
      advance_credits,
      payments,
      member_obligations,
      welfare_dues,
      program_levies,
      member_children,
      otp_codes,
      sms_logs,
      audit_logs,
      members,
      users
    RESTART IDENTITY CASCADE;
  `);

  const { rows: roleRows } = await pool.query(`SELECT id, name FROM roles`);
  const roleMap = new Map(roleRows.map((r) => [r.name, r.id]));

  const adminHash = await bcrypt.hash('Admin@108', 8);
  const execHash = await bcrypt.hash('Exec@108', 8);
  const pinHash = await bcrypt.hash('1234', 8);

  // 1 Super Admin
  await pool.query(
    `INSERT INTO users (username, email, full_name, password_hash, role_id, position)
     VALUES ('superadmin', 'admin@taw108.org', 'Nana Kwame Mensah', $1, $2, 'Super Admin')`,
    [adminHash, roleMap.get('Super Admin')]
  );

  // 5 Executives (staff logins + member records)
  const executives = [
    { username: 'exec1', name: 'Abena Osei Bonsu', position: 'Chairman', phone: '0244100001' },
    { username: 'exec2', name: 'Kofi Boateng', position: 'Vice Chairman', phone: '0244100002' },
    { username: 'exec3', name: 'Akosua Frimpong', position: 'General Secretary', phone: '0244100003' },
    { username: 'exec4', name: 'Kwame Nkrumah-Owusu', position: 'Treasurer', phone: '0244100004' },
    { username: 'exec5', name: 'Yaa Mensah-Bonsu', position: 'Financial Secretary', phone: '0244100005' },
  ];

  const usedCodes = new Set();

  for (let i = 0; i < executives.length; i++) {
    const ex = executives[i];
    await pool.query(
      `INSERT INTO users (username, email, full_name, password_hash, role_id, position)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ex.username, `${ex.username}@taw108.org`, ex.name, execHash, roleMap.get('Executive'), ex.position]
    );
    const code = genCode(usedCodes);
    const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(ex.name)}&backgroundColor=0f5132`;
    await pool.query(
      `INSERT INTO members (member_number, full_name, phone_number, platform, status, registration_fee_pesewas, registration_payment_method, registration_payment_ref, avatar_url, pin_hash)
       VALUES ($1, $2, $3, 'WhatsApp', 'Active', 2000, 'Mobile Money', $4, $5, $6)`,
      [code, `${ex.name} (${ex.position})`, ex.phone, `REG-EXEC-${101 + i}`, avatarUrl, pinHash]
    );
    if (i === 0) console.log('EXEC_1_MEMBER_ID:', code, ex.name);
  }

  // 30 General Members (all Active, all paid GH₵20 registration)
  const firstNames = ['Kwabena', 'Ama', 'Yaw', 'Akua', 'Kwadwo', 'Adwoa', 'Kwasi', 'Afia', 'Kojo', 'Yaa', 'Fiifi', 'Efua', 'Nii', 'Esi', 'Papa', 'Maame', 'Kweku', 'Aba', 'Ato', 'Naa', 'Nana', 'Serwaa', 'Kofi', 'Abena', 'Kwame', 'Akosua', 'mensah', 'Osei', 'Boakye', 'Addo'];
  const lastNames = ['Asante', 'Serwaa', 'Ofori', 'Afriyie', 'Appiah', 'Konadu', 'Amoah', 'Pokuaa', 'Owusu', 'Asantewaa', 'Biney', 'Sutherland', 'Lamptey', 'Mansa', 'Yaw', 'Esi', 'Baako', 'Forson', 'Quayson', 'Ayeley', 'Gyamfi', 'Tetteh', 'Opoku', 'Agyemang', 'Baffour', 'Mensah', 'Darko', 'Sarpong', 'Antwi', 'Kwarteng'];

  let firstGeneral = null;
  for (let i = 0; i < 30; i++) {
    const fullName = `${firstNames[i]} ${lastNames[i]}`;
    const phone = `0244200${String(101 + i)}`;
    const code = genCode(usedCodes);
    const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(fullName)}&backgroundColor=0f5132`;
    await pool.query(
      `INSERT INTO members (member_number, full_name, phone_number, platform, status, registration_fee_pesewas, registration_payment_method, registration_payment_ref, avatar_url, pin_hash)
       VALUES ($1, $2, $3, $4, 'Active', 2000, 'Mobile Money', $5, $6, $7)`,
      [code, fullName, phone, i % 2 === 0 ? 'WhatsApp' : 'Telegram', `REG-MEM-${201 + i}`, avatarUrl, pinHash]
    );
    if (i === 0) firstGeneral = { code, fullName, phone };
  }

  console.log('FIRST_GENERAL_MEMBER:', firstGeneral);
  console.log('TOTAL_MEMBERS_CREATED: 35 (5 Executives + 30 General Members)');
  await pool.end();
})();

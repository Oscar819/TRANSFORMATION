const bcrypt = require('bcryptjs');
const { getPool } = require('./index');
const { toPesewas, calculateLevyShares } = require('../utils/currency');

async function seedIfEmpty() {
  const db = getPool();
  const { rows: existingRoles } = await db.query(`SELECT COUNT(*) AS cnt FROM roles`);
  if (Number(existingRoles[0].cnt) > 0) return;

  // 1. Roles & Permissions
  const roles = [
    ['Super Admin', 'Full system access'],
    ['Executive', 'Manage members, dues, levies, payments, SMS, and reports'],
    ['General Member', 'Personal portal access only'],
  ];
  for (const [name, desc] of roles) {
    await db.query(`INSERT INTO roles (name, description) VALUES ($1, $2)`, [name, desc]);
  }

  const { rows: roleRows } = await db.query(`SELECT id, name FROM roles`);
  const roleMap = new Map(roleRows.map((r) => [r.name, r.id]));

  // 2. Staff Users (1 Super Admin + 3 Executives)
  const adminHash = await bcrypt.hash('Admin@108', 8);
  const execHash = await bcrypt.hash('Exec@108', 8);

  await db.query(
    `INSERT INTO users (username, email, full_name, password_hash, role_id) VALUES
     ('superadmin', 'admin@taw108.org', 'Nana Kwame Mensah', $1, $2),
     ('exec1', 'exec1@taw108.org', 'Abena Osei Bonsu', $3, $4),
     ('exec2', 'exec2@taw108.org', 'Kofi Boateng', $3, $4),
     ('exec3', 'exec3@taw108.org', 'Akosua Frimpong', $3, $4)`,
    [adminHash, roleMap.get('Super Admin'), execHash, roleMap.get('Executive')]
  );

  // 3. 20 General Members
  const memberNames = [
    'Kwabena Asante', 'Ama Serwaa', 'Yaw Ofori', 'Akua Afriyie', 'Kwadwo Appiah',
    'Adwoa Konadu', 'Kwasi Amoah', 'Afia Pokuaa', 'Kojo Owusu', 'Yaa Asantewaa',
    'Fiifi Biney', 'Efua Sutherland', 'Nii Lamptey', 'Esi Mansa', 'Papa Yaw',
    'Maame Esi', 'Kweku Baako', 'Aba Forson', ' Ato Quayson', 'Naa Ayeley',
  ];

  const pinHash = await bcrypt.hash('1234', 8);
  for (let i = 0; i < memberNames.length; i++) {
    const num = `TAW-${String(i + 1).padStart(4, '0')}`;
    const phone = `0244000${String(101 + i)}`;
    const status = i === 19 ? 'Inactive' : 'Active';
    const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(memberNames[i].trim())}&backgroundColor=0f5132`;
    await db.query(
      `INSERT INTO members (member_number, full_name, phone_number, platform, fathers_name, mothers_name, spouses_name, status, avatar_url, pin_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        num,
        memberNames[i].trim(),
        phone,
        i % 2 === 0 ? 'WhatsApp' : 'Telegram',
        `Mr. ${memberNames[i].trim().split(' ')[1] || 'Asante'}`,
        `Mrs. ${memberNames[i].trim().split(' ')[1] || 'Asante'}`,
        i % 3 === 0 ? 'Spouse Demo' : null,
        status,
        avatarUrl,
        pinHash,
      ]
    );
  }

  const { rows: members } = await db.query(`SELECT id, member_number, full_name FROM members WHERE status = 'Active' ORDER BY id ASC`);

  // Add children for first 3 members
  await db.query(
    `INSERT INTO member_children (member_id, child_name, child_age) VALUES
     ($1, 'Kwame Asante Jr.', 8),
     ($1, 'Akosua Asante', 5),
     ($2, 'Kofi Serwaa', 10)`,
    [members[0].id, members[1].id]
  );

  // 4. Welfare Dues (Monthly GH₵50)
  const { rows: dueRows } = await db.query(
    `INSERT INTO welfare_dues (title, amount_pesewas, frequency, payment_deadline, description, created_by)
     VALUES ('Monthly Welfare Dues - Dec 2026', 5000, 'Monthly', '2026-12-31', 'Standard monthly welfare contribution', 1),
            ('Monthly Welfare Dues - Nov 2026', 5000, 'Monthly', '2026-11-30', 'November monthly welfare contribution', 1)
     RETURNING *`
  );

  // 5. Program Levies (2 levies)
  const { baseShare: share1, remainder: rem1, shares: shares1 } = calculateLevyShares(
    toPesewas(1000),
    members.length
  );
  const { rows: levy1Rows } = await db.query(
    `INSERT INTO program_levies (program_name, description, total_cost_pesewas, applicable_member_count, base_share_pesewas, remainder_pesewas, payment_deadline, payment_instructions, created_by)
     VALUES ('Ashanti Community Outreach', 'Annual community support program', $1, $2, $3, $4, '2026-12-28', 'Pay via MoMo 0244-108-108 or Cash to Treasurer', 1)
     RETURNING *`,
    [toPesewas(1000), members.length, share1, rem1]
  );

  const { baseShare: share2, remainder: rem2, shares: shares2 } = calculateLevyShares(
    toPesewas(1900),
    members.length
  );
  const { rows: levy2Rows } = await db.query(
    `INSERT INTO program_levies (program_name, description, total_cost_pesewas, applicable_member_count, base_share_pesewas, remainder_pesewas, payment_deadline, payment_instructions, created_by)
     VALUES ('Foundation Anniversary Levy', '2026 Anniversary Celebration', $1, $2, $3, $4, '2027-01-15', 'Bank Transfer or MoMo', 1)
     RETURNING *`,
    [toPesewas(1900), members.length, share2, rem2]
  );

  // Assign obligations & simulate varied payment states:
  // Members 0-4: Fully Paid
  // Members 5-9: Partially Paid
  // Members 10-13: Paid Ahead (with Advance Credit)
  // Members 14-16: Overdue (Nov due unpaid)
  // Members 17-18: Unpaid
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const isOverdueGroup = i >= 14 && i <= 16;
    const isPaidGroup = i <= 4;
    const isPartialGroup = i >= 5 && i <= 9;
    const isAheadGroup = i >= 10 && i <= 13;

    // Dec Welfare Due
    const decPaid = isPaidGroup || isAheadGroup ? 5000 : isPartialGroup ? 2500 : 0;
    const decStatus = isAheadGroup ? 'Paid Ahead' : isPaidGroup ? 'Paid' : isPartialGroup ? 'Partially Paid' : 'Unpaid';
    await db.query(
      `INSERT INTO member_obligations (member_id, obligation_type, welfare_due_id, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
       VALUES ($1, 'welfare_due', $2, $3, 5000, $4, '2026-12-31', $5)`,
      [m.id, dueRows[0].id, dueRows[0].title, decPaid, decStatus]
    );

    // Nov Welfare Due (Overdue for 14-16)
    if (isOverdueGroup) {
      await db.query(
        `INSERT INTO member_obligations (member_id, obligation_type, welfare_due_id, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
         VALUES ($1, 'welfare_due', $2, $3, 5000, 0, '2026-11-30', 'Overdue')`,
        [m.id, dueRows[1].id, dueRows[1].title]
      );
    }

    // Levy 1
    const l1Paid = isPaidGroup || isAheadGroup ? shares1[i] : 0;
    const l1Status = isAheadGroup ? 'Paid Ahead' : isPaidGroup ? 'Paid' : 'Unpaid';
    await db.query(
      `INSERT INTO member_obligations (member_id, obligation_type, program_levy_id, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
       VALUES ($1, 'program_levy', $2, $3, $4, $5, '2026-12-28', $6)`,
      [m.id, levy1Rows[0].id, levy1Rows[0].program_name, shares1[i], l1Paid, l1Status]
    );

    // Levy 2
    await db.query(
      `INSERT INTO member_obligations (member_id, obligation_type, program_levy_id, title, amount_due_pesewas, amount_paid_pesewas, due_date, status)
       VALUES ($1, 'program_levy', $2, $3, $4, 0, '2027-01-15', 'Unpaid')`,
      [m.id, levy2Rows[0].id, levy2Rows[0].program_name, shares2[i]]
    );

    // Record sample payments & advance credits
    if (isPaidGroup || isPartialGroup || isAheadGroup) {
      const payAmt = isAheadGroup ? 15000 : isPaidGroup ? 5000 + shares1[i] : 2500;
      const { rows: pRows } = await db.query(
        `INSERT INTO payments (transaction_ref, member_id, category, amount_pesewas, payment_date, payment_method, notes, recorded_by)
         VALUES ($1, $2, 'general', $3, '2026-12-10', 'Mobile Money', 'Seeded demo payment', 1)
         RETURNING id`,
        [`TAW-PAY-DEMO-${String(i + 1).padStart(3, '0')}`, m.id, payAmt]
      );
      if (isAheadGroup) {
        const credit = 15000 - (5000 + shares1[i]);
        if (credit > 0) {
          await db.query(
            `INSERT INTO advance_credits (member_id, source_payment_id, amount_pesewas, remaining_pesewas, notes)
             VALUES ($1, $2, $3, $3, 'Advance credit from overpayment')`,
            [m.id, pRows[0].id, credit]
          );
        }
      }
    }
  }

  await db.query(`INSERT INTO sms_settings (sender_id, provider_name, is_enabled) VALUES ('TAWELFARE', 'Simulated', TRUE)`);
}

module.exports = { seedIfEmpty };

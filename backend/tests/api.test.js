const test = require('node:test');
const assert = require('node:assert/strict');
const { initDb } = require('../src/db');
const { seedIfEmpty } = require('../src/db/seed');
const { createApp } = require('../src/app');
const { toPesewas, calculateLevyShares } = require('../src/utils/currency');

let server;
let baseUrl;

test.before(async () => {
  await initDb();
  await seedIfEmpty();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  if (server) server.close();
});

test('Currency & Program Levy exact pesewa rounding (GH₵10,000 / 300)', () => {
  const total = toPesewas(10000);
  const { baseShare, remainder, shares } = calculateLevyShares(total, 300);
  assert.equal(baseShare, 3333);
  assert.equal(remainder, 100);
  const sum = shares.reduce((a, b) => a + b, 0);
  assert.equal(sum, total);
});

test('Staff login, Member RBAC isolation, and Member PIN/OTP login', async () => {
  // 1. Staff login
  const staffRes = await fetch(`${baseUrl}/api/auth/staff/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'exec1', password: 'Exec@108' }),
  });
  assert.equal(staffRes.status, 200);
  const staffData = await staffRes.json();
  assert.equal(staffData.user.role, 'Executive');

  // 2. Member PIN login (TAW-0001)
  const pinRes = await fetch(`${baseUrl}/api/auth/member/pin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ memberNumber: 'TAW-0001', pin: '1234' }),
  });
  assert.equal(pinRes.status, 200);
  const pinData = await pinRes.json();
  assert.equal(pinData.user.memberNumber, 'TAW-0001');

  // 3. Member cannot view another member's record (id=2)
  const forbiddenRes = await fetch(`${baseUrl}/api/members/2`, {
    headers: { Authorization: `Bearer ${pinData.token}` },
  });
  assert.equal(forbiddenRes.status, 403);

  // 4. Member cannot access executive summary
  const execForbidden = await fetch(`${baseUrl}/api/reports/executive-summary`, {
    headers: { Authorization: `Bearer ${pinData.token}` },
  });
  assert.equal(execForbidden.status, 403);

  // 5. Member OTP login (simulated)
  const otpReq = await fetch(`${baseUrl}/api/auth/member/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phoneNumber: '0244000101' }),
  });
  assert.equal(otpReq.status, 200);
  const otpReqData = await otpReq.json();
  assert.ok(otpReqData.simulatedOtp);

  const otpVerify = await fetch(`${baseUrl}/api/auth/member/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phoneNumber: '0244000101', otp: otpReqData.simulatedOtp }),
  });
  assert.equal(otpVerify.status, 200);
});

test('Member registration, overpayment advance credit, and controlled reversal', async () => {
  const staffRes = await fetch(`${baseUrl}/api/auth/staff/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'superadmin', password: 'Admin@108' }),
  });
  const { token } = await staffRes.json();

  // Register TAW-0021
  const regRes = await fetch(`${baseUrl}/api/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      fullName: 'Kofi Mensah Test',
      phoneNumber: '0244999888',
      platform: 'WhatsApp',
      children: [{ childName: 'Baby Mensah', childAge: 2 }],
    }),
  });
  assert.equal(regRes.status, 201);
  const { member } = await regRes.json();
  assert.equal(member.member_number, 'TAW-0021');

  // Record GH₵100 payment for member with GH₵0 obligations -> GH₵100 advance credit
  const payRes = await fetch(`${baseUrl}/api/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      memberId: member.id,
      amount: 100,
      paymentDate: '2026-12-17',
      paymentMethod: 'Mobile Money',
      notes: 'Test overpayment',
    }),
  });
  assert.equal(payRes.status, 201);
  const payData = await payRes.json();
  assert.equal(payData.advanceCredit, 100);

  // Reverse the payment
  const revRes = await fetch(`${baseUrl}/api/payments/${payData.payment.id}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ reason: 'Entered in error during test' }),
  });
  assert.equal(revRes.status, 200);
  const revData = await revRes.json();
  assert.equal(revData.payment.is_reversed, true);
});

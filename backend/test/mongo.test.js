const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.MONGOMS_VERSION ||= '7.0.14';
process.env.MONGOMS_DOWNLOAD_DIR ||= require('node:path').resolve(__dirname, '../.test-mongodb');
const cachedBinary = require('node:path').join(process.env.MONGOMS_DOWNLOAD_DIR, process.platform === 'win32' ? 'mongod.exe' : 'mongod');
if (require('node:fs').existsSync(cachedBinary)) process.env.MONGOMS_SYSTEM_BINARY ||= cachedBinary;

// Test the production router and real transactions, never the user's database.
process.env.DEMO_MODE = 'false';
process.env.DATABASE_MODE = 'mongo';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.CAPTCHA_SECRET = crypto.randomBytes(32).toString('hex');
process.env.EMAIL_OTP_SECRET = crypto.randomBytes(32).toString('hex');
const app = require('../src/app');
const User = require('../src/models/User');
const Equipment = require('../src/models/Equipment');
const LabBay = require('../src/models/LabBay');
const Loan = require('../src/models/Loan');
const { VerificationChallenge } = require('../src/models/Challenge');
let replica, server, base, users, item, other, bay;
const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const token = (user) => jwt.sign({ sub: user.id, role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: '24h' });
async function request(path, user, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${token(user)}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
const reserve = (user, equipment = item, startsAt = at(2), endsAt = at(4)) =>
  request('/borrower/loans', user, { equipmentId: equipment.id, startsAt, endsAt });
const edit = (patch = {}) => ({
  name: item.name, description: '', category: item.category, labName: item.labName,
  bayName: item.bayName, stock: item.stock, bayCapacity: bay.capacity,
  windows: item.windows, ...patch,
});

before(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replica.getUri(), { dbName: 'campus_tests' });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (replica) await replica.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  users = await User.create(['borrower', 'borrower', 'borrower', 'attendant', 'admin'].map((role, index) => ({
    name: `User ${index}`, email: `test${index}@example.edu`, role, passwordHash: 'unused-test-hash',
  })));
  bay = await LabBay.create({ labName: 'Engineering', bayName: 'E1', capacity: 2 });
  [item, other] = await Equipment.create(['Scope', 'Robot'].map((name) => ({
    name, category: 'Electronics', labName: bay.labName, bayName: bay.bayName,
    attendant: users[3]._id, stock: 2, windows: [{ startsAt: at(-24), endsAt: at(48) }],
  })));
});

test('Mongo: borrower overlap rejected, adjacent windows allowed, availability personalized', async () => {
  const start = at(2), end = at(4);
  assert.equal((await reserve(users[0], item, start, end)).status, 201);
  assert.equal((await reserve(users[0], other, start, end)).status, 409);
  const query = new URLSearchParams({ startsAt: start, endsAt: end });
  assert.deepEqual((await request(`/equipment/availability?${query}`, users[0])).body.items, []);
  assert.equal((await request(`/equipment/availability?${query}`, users[1])).body.items.length, 2);
  assert.equal((await reserve(users[0], other, end, at(6))).status, 201);
});
test('Mongo: simultaneous requests never exceed stock or shared bay capacity', async () => {
  item.stock = 1;
  await item.save();
  const start = at(2), end = at(4);
  const results = await Promise.all([reserve(users[0], item, start, end), reserve(users[1], item, start, end)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const winner = results[0].status === 201 ? 0 : 1;
  assert.equal((await reserve(users[2], other, start, end)).status, 201);
  assert.equal((await reserve(users[1 - winner], other, start, end)).status, 409);
  assert.equal(await Loan.countDocuments(), 2);
});
test('Mongo: simultaneous bookings for one borrower serialize across equipment', async () => {
  const start = at(2), end = at(4);
  const results = await Promise.all([reserve(users[0], item, start, end), reserve(users[0], other, start, end)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});
test('Mongo: booking and stock edit racing each other preserve capacity', async () => {
  await reserve(users[0]);
  const results = await Promise.all([
    reserve(users[1]),
    request(`/attendant/equipment/${item.id}`, users[3], edit({ stock: 1 }), 'PUT'),
  ]);
  const saved = await Equipment.findById(item.id);
  assert.ok(await Loan.countDocuments({ equipment: item._id }) <= saved.stock);
  assert.ok(results.some((result) => result.status === 409));
});
test('Mongo: inventory, bay capacity, movement, and window edits protect reservations', async () => {
  await reserve(users[0]);
  await reserve(users[1]);
  for (const patch of [
    { stock: 1 }, { bayCapacity: 1 }, { bayName: 'E2' },
    { windows: [{ startsAt: at(5), endsAt: at(8) }] },
    { windows: [{ startsAt: at(1), endsAt: at(8) }, { startsAt: at(2), endsAt: at(4) }] },
  ]) assert.equal((await request(`/attendant/equipment/${item.id}`, users[3], edit(patch), 'PUT')).status, 409);
  assert.equal((await request(`/attendant/bays/${bay.id}/capacity`, users[3], { capacity: 1 }, 'PUT')).status, 409);
  assert.equal((await request(`/attendant/equipment/${item.id}`, users[3], edit({ stock: 3 }), 'PUT')).status, 200);
});
test('Mongo: role authorization, ownership and overdue checkout visibility', async () => {
  assert.equal((await request('/admin/directory', users[0])).status, 403);
  assert.equal((await request('/attendant/equipment', users[0])).status, 403);
  assert.equal((await request('/borrower/loans')).status, 401);
  const stranger = await User.create({ name: 'Other attendant', email: 'other@example.edu', role: 'attendant', passwordHash: 'unused' });
  assert.equal((await request(`/attendant/equipment/${item.id}`, stranger, edit(), 'PUT')).status, 404);
  const loan = await Loan.create({ borrower: users[0]._id, equipment: item._id, attendant: users[3]._id,
    startsAt: at(-4), endsAt: at(-1), status: 'active' });
  assert.equal((await request('/attendant/loans', users[3])).body.loans.length, 1);
  assert.equal((await request(`/attendant/loans/${loan.id}/status`, users[3], { status: 'completed' }, 'PATCH')).status, 200);
});
test('Mongo: early checkout blocked; admin station filter and charts work', async () => {
  const booked = await reserve(users[0]);
  assert.equal((await request(`/attendant/loans/${booked.body.loan._id}/status`, users[3], { status: 'active' }, 'PATCH')).status, 409);
  assert.equal((await request('/admin/loans?bayName=missing', users[4])).body.loans.length, 0);
  assert.equal((await request('/admin/loans?bayName=E1', users[4])).body.loans.length, 1);
  const charts = (await request('/admin/analytics', users[4])).body;
  assert.equal(charts.topBorrowers[0].loanCount, 1);
  assert.equal(charts.topEquipment[0].name, 'Scope');
});
test('Mongo: CAPTCHA required; verification creates account; JWT lasts 24h and logout revokes it', async () => {
  assert.equal((await request('/auth/register', null, { email: 'new@example.edu' })).status, 400);
  assert.equal((await request('/auth/login', null, { email: users[0].email })).status, 400);
  const code = crypto.randomInt(100000, 999999).toString();
  const email = 'verified@example.edu';
  await VerificationChallenge.create({ email,
    codeHash: crypto.createHmac('sha256', process.env.EMAIL_OTP_SECRET).update(code).digest('hex'),
    userData: { name: 'Verified student', role: 'borrower', passwordHash: 'test-hash' },
    expiresAt: new Date(Date.now() + 600000),
  });
  assert.equal(await User.countDocuments({ email }), 0);
  assert.equal((await request('/auth/verify-email', null, { email, code: 'wrong' })).status, 400);
  const verified = await request('/auth/verify-email', null, { email, code });
  assert.equal(verified.status, 201);
  assert.equal(await User.countDocuments({ email }), 1);
  const payload = jwt.verify(verified.body.token, process.env.JWT_SECRET);
  assert.equal(payload.exp - payload.iat, 86400);
  const headers = { Authorization: `Bearer ${verified.body.token}` };
  assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers })).status, 200);
  assert.equal((await fetch(`${base}/me`, { headers })).status, 401);
});
test('Mongo: registration sends OTP before account creation and login consumes CAPTCHA', async (t) => {
  // Replace the mail transport only; all HTTP routes, hashes and DB operations are real.
  let delivered;
  process.env.EMAIL_PROVIDER = 'smtp';
  process.env.EMAIL_HOST = 'smtp.example.test';
  process.env.EMAIL_PORT = '587';
  process.env.EMAIL_USER = 'test@example.test';
  process.env.EMAIL_PASSWORD = crypto.randomBytes(16).toString('hex');
  t.mock.method(require('nodemailer'), 'createTransport', () => ({ sendMail: async (message) => { delivered = message; } }));
  async function captcha() {
    const result = (await request('/auth/captcha')).body;
    const numbers = result.question.match(/\d+/g).map(Number);
    return { captchaId: result.captchaId, captchaAnswer: numbers[0] + numbers[1] };
  }
  const email = 'new-student@example.edu', password = crypto.randomBytes(16).toString('hex');
  const registration = await request('/auth/register', null, {
    name: 'New student', email, password, role: 'borrower', ...await captcha(),
  });
  assert.equal(registration.status, 202);
  assert.equal(registration.body.verificationCode, undefined);
  assert.equal(await User.countDocuments({ email }), 0);
  assert.equal(delivered.to, email);
  const code = delivered.text.match(/\b\d{6}\b/)[0];
  assert.equal((await request('/auth/verify-email', null, { email, code })).status, 201);
  assert.equal((await request('/auth/verify-email', null, { email, code })).status, 400);
  const challenge = await captcha();
  assert.equal((await request('/auth/login', null, { email, password, ...challenge })).status, 200);
  assert.equal((await request('/auth/login', null, { email, password, ...challenge })).status, 400);
});

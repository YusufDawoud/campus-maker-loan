process.env.DEMO_MODE = 'true';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { demoRouter, resetDemoData } = require('../src/demo/api');
const { loadEnv } = require('../src/config/env');

function captchaFor(question) {
  const [left, right] = question.split(' = ?')[0].split(' + ').map(Number);
  return String(left + right);
}

test('in-memory demo supports role login, loan conflicts, and admin analytics', async (t) => {
  resetDemoData();
  const app = express();
  app.use(express.json());
  app.use('/api', demoRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  async function login(email) {
    const captchaResponse = await fetch(`${baseUrl}/auth/captcha`);
    const challenge = await captchaResponse.json();
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'demo-password',
        captchaId: challenge.captchaId,
        captchaAnswer: captchaFor(challenge.question),
      }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).token;
  }

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).database, 'in-memory demo');

  const studentToken = await login('student@example.edu');
  const startsAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  const availability = await fetch(`${baseUrl}/equipment/availability?startsAt=${encodeURIComponent(startsAt.toISOString())}&endsAt=${encodeURIComponent(endsAt.toISOString())}`);
  const { items } = await availability.json();
  assert.equal(items.length, 4);

  const requestLoan = (equipmentId) => fetch(`${baseUrl}/borrower/loans`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ equipmentId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }),
  });
  const firstLoan = await requestLoan(items[0]._id);
  assert.equal(firstLoan.status, 201);
  const firstLoanBody = await firstLoan.json();
  assert.equal(firstLoanBody.loan.status, 'upcoming');

  const conflictingLoan = await requestLoan(items[1]._id);
  assert.equal(conflictingLoan.status, 409);

  const attendantToken = await login('attendant@example.edu');
  const attendantLoans = await fetch(`${baseUrl}/attendant/loans`, {
    headers: { authorization: `Bearer ${attendantToken}` },
  });
  assert.equal((await attendantLoans.json()).loans.length, 1);

  const adminToken = await login('admin@example.edu');
  const analytics = await fetch(`${baseUrl}/admin/analytics`, {
    headers: { authorization: `Bearer ${adminToken}` },
  });
  const analyticsBody = await analytics.json();
  assert.equal(analyticsBody.topBorrowers[0].loanCount, 1);
  assert.equal(analyticsBody.topEquipment[0].name, items[0].name);
});

test('demo mode cannot start with a production environment', () => {
  const previousMode = process.env.DEMO_MODE;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.DEMO_MODE = 'true';
  process.env.NODE_ENV = 'production';
  assert.throws(() => loadEnv(), /cannot be enabled in production/);
  if (previousMode === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = previousMode;
  if (previousEnvironment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousEnvironment;
});

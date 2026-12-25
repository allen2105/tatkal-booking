// Tests a real server process over HTTP.
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('child_process');
const path = require('path');
const { runLoadTest } = require('../scripts/load-test');

const adminPassword = 'test-password';
const admin = { Authorization: `Bearer ${adminPassword}` };
const PORT = 3101;
const baseUrl = `http://localhost:${PORT}`;
let server;
let tomorrow;

before(async () => {
  server = fork(path.join(__dirname, '..', 'server.js'), {
    env: { ...process.env, PORT, ADMIN_PASSWORD: adminPassword, NODE_ENV: 'test' },
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw new Error('The test server stopped.');
    if (await fetch(`${baseUrl}/health`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  tomorrow = (await send('GET', '/api/catalog')).data.lastTatkalDate;
});

after(() => {
  server.kill();
});

beforeEach(async () => {
  assert.equal((await send('POST', '/api/admin/reset', { headers: admin })).status, 200);
});

async function send(method, path, { body, cookie, headers } = {}) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...headers },
    body: body && JSON.stringify(body),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}

function journey(passengers = [{ name: 'Asha Rao', age: 30, gender: 'Female' }]) {
  return { trainNumber: '12951', date: tomorrow, classCode: '3A', quota: 'TQ', passengers };
}

test('register, sign in, and sign out', async () => {
  const account = { userId: 'asha_r', name: 'Asha Rao', email: 'asha@example.com', password: 'long-password' };
  const registered = await send('POST', '/api/auth/register', { body: account });
  assert.equal(registered.status, 201);
  assert.deepEqual(registered.data.user, { userId: 'asha_r', name: 'Asha Rao', email: 'asha@example.com' });
  assert.equal((await send('POST', '/api/auth/register', { body: account })).status, 409);

  const login = (identifier, password) => send('POST', '/api/auth/login', { body: { identifier, password } });
  assert.equal((await login('asha_r', 'wrong-password')).status, 401);
  assert.equal((await login('nobody', 'long-password')).status, 401);
  const { cookie, status } = await login('ASHA@example.com', 'long-password');
  assert.equal(status, 200);

  assert.equal((await send('GET', '/api/bookings', { cookie })).status, 200);
  await send('POST', '/api/auth/logout', { cookie });
  assert.equal((await send('GET', '/api/bookings', { cookie })).status, 401);
});

test('two people registering one user ID together: only one succeeds', async () => {
  const register = (email) => send('POST', '/api/auth/register', {
    body: { userId: 'same_id', name: 'Someone', email, password: 'long-password' },
  });
  const results = await Promise.all([register('a@example.com'), register('b@example.com')]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
});

test('bookings need sign-in and are private to their owner', async () => {
  assert.equal((await send('POST', '/api/bookings', { body: journey() })).status, 401);
  const { cookie: asha } = await send('POST', '/api/auth/guest');
  const { cookie: ben } = await send('POST', '/api/auth/guest');

  const { status, data } = await send('POST', '/api/bookings', { body: journey(), cookie: asha });
  assert.equal(status, 201);
  assert.equal((await send('GET', `/api/bookings/${data.pnr}`, { cookie: asha })).status, 200);
  assert.equal((await send('GET', `/api/bookings/${data.pnr}`, { cookie: ben })).status, 404);
  assert.equal((await send('POST', `/api/bookings/${data.pnr}/cancel`, { cookie: ben })).status, 404);
  assert.equal((await send('POST', `/api/bookings/${data.pnr}/cancel`, { cookie: asha })).data.status, 'CANCELLED');
});

test('bad input gets a clear error', async () => {
  const { cookie } = await send('POST', '/api/auth/guest');
  assert.equal((await send('POST', '/api/bookings', { body: journey([]), cookie })).status, 400);
  assert.equal((await send('POST', '/api/bookings', { cookie })).status, 404);
  assert.equal((await send('GET', '/api/trains?from=NDLS&to=NDLS')).status, 400);
  assert.equal((await send('GET', '/api/nothing')).status, 404);
});

test('admin actions need the admin password', async () => {
  assert.equal((await send('POST', '/api/admin/reset')).status, 403);
  assert.equal((await send('GET', '/api/admin/summary')).status, 403);
  assert.equal((await send('GET', '/api/admin/summary', { headers: admin })).data.bookings, 0);
});

test('the simulation shows the bug and the fix without touching real bookings', async () => {
  const { cookie } = await send('POST', '/api/auth/guest');
  const run = async (safe) => (await send('POST', '/api/simulate', { body: { safe }, cookie })).data;
  const safe = await run(true);
  assert.equal(safe.confirmed, 50);
  assert.equal(safe.doubleBooked, 0);
  assert.ok((await run(false)).doubleBooked > 0);
  assert.equal((await send('GET', '/api/admin/summary', { headers: admin })).data.bookings, 0);
});

test('500 simultaneous users fill exactly 50 different seats', async () => {
  const { summary, passed } = await runLoadTest(baseUrl, adminPassword);
  assert.ok(passed, JSON.stringify(summary));
});

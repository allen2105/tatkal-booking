// 500 users book one Tatkal coach with 50 seats at the same moment.
// Exactly 50 must get a seat, and no seat may be given out twice.
// WARNING: resets the railway first, which clears all bookings.
// Usage: npm run load-test            (the server must already be running)
//        node scripts/load-test.js https://your-app.onrender.com
// Set ADMIN_PASSWORD if it isn't the local default.
const USERS = 500;
const SEATS = 50;
const WAITLIST = 10;
const JOURNEY = { trainNumber: '12951', from: 'NDLS', to: 'MMCT', classCode: '3A', quota: 'TQ' };

async function send(method, url, { body, headers } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  });
  return { response, data: await response.json() };
}

async function runLoadTest(baseUrl, adminPassword) {
  const admin = { Authorization: `Bearer ${adminPassword}` };
  const reset = await send('POST', `${baseUrl}/api/admin/reset`, { headers: admin });
  if (!reset.response.ok) throw new Error(`Reset failed: ${reset.data.error}`);
  const { data: catalog } = await send('GET', `${baseUrl}/api/catalog`);
  const date = catalog.lastTatkalDate;

  // Sign in 500 different users before the rush starts.
  const cookies = await Promise.all(Array.from({ length: USERS }, async () => {
    const { response } = await send('POST', `${baseUrl}/api/auth/guest`);
    if (!response.ok) throw new Error(`Guest sign-in failed with status ${response.status}`);
    return response.headers.get('set-cookie').split(';')[0];
  }));

  const start = performance.now();
  // Start every booking without waiting for the previous one.
  const results = await Promise.all(cookies.map(async (cookie) => {
    const sentAt = performance.now();
    const { response, data } = await send('POST', `${baseUrl}/api/bookings`, {
      headers: { Cookie: cookie },
      body: { ...JOURNEY, date, passengers: [{ name: 'Load Test', age: 30, gender: 'Other' }] },
    });
    return { status: response.status, data, ms: performance.now() - sentAt };
  }));
  const seconds = (performance.now() - start) / 1000;

  const passengers = results.filter(({ status }) => status === 201).map(({ data }) => data.passengers[0]);
  const confirmed = passengers.filter(({ status }) => status === 'CNF');
  const seats = new Set(confirmed.map(({ seat }) => `${seat.coach}-${seat.number}`));
  const times = results.map(({ ms }) => ms).sort((a, b) => a - b);
  const query = new URLSearchParams({ from: JOURNEY.from, to: JOURNEY.to, date, quota: JOURNEY.quota });
  const { data: trains } = await send('GET', `${baseUrl}/api/trains?${query}`);
  const coach = trains
    .find(({ number }) => number === JOURNEY.trainNumber).classes
    .find(({ code }) => code === JOURNEY.classCode);

  const summary = {
    requests: USERS,
    confirmed: confirmed.length,
    differentSeats: seats.size,
    waitlisted: passengers.length - confirmed.length,
    refused: results.filter(({ status }) => status === 409).length,
    seatsLeft: coach.available,
    seconds: Number(seconds.toFixed(2)),
    p95Ms: Math.round(times[Math.floor(times.length * 0.95)]),
  };
  const passed =
    summary.confirmed === SEATS &&
    summary.differentSeats === SEATS &&
    summary.waitlisted === WAITLIST &&
    summary.refused === USERS - SEATS - WAITLIST &&
    summary.seatsLeft === 0;
  return { summary, passed };
}

async function main() {
  const baseUrl = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
  const { summary, passed } = await runLoadTest(baseUrl, process.env.ADMIN_PASSWORD || 'admin');
  console.table(summary);
  console.log(passed ? 'PASS' : 'FAIL');
  if (!passed) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Load test could not finish:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { runLoadTest };

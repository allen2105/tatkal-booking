// Tests the booking rules directly, with a fixed clock.
const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { createBookingSystem } = require('../booking');

const TODAY = '2026-06-10';
const TOMORROW = '2026-06-11';
let clock;
let railway;

beforeEach(() => {
  clock = new Date(`${TODAY}T09:00:00+05:30`);
  railway = createBookingSystem({ now: () => clock });
});

function person(name, extra = {}) {
  return { name, age: 30, gender: 'Female', ...extra };
}

// 12951 runs New Delhi to Mumbai at 16:55. Its Tatkal 2A coach has 6 seats.
function book(userId, passengers, extra = {}) {
  return railway.book({
    userId, trainNumber: '12951', date: TOMORROW, classCode: '2A', quota: 'TQ', passengers, ...extra,
  }).booking;
}

function available() {
  const trains = railway.search({ from: 'NDLS', to: 'MMCT', date: TOMORROW, quota: 'TQ' });
  return trains.find(({ number }) => number === '12951').classes.find(({ code }) => code === '2A').available;
}

const four = ['Asha', 'Ben', 'Chitra', 'Dev'].map((name) => person(name));

test('passengers get different seats and their preferred berths', () => {
  const booking = book('u1', [person('Asha'), person('Ben', { preference: 'Lower' })]);
  assert.match(booking.pnr, /^\d{10}$/);
  assert.equal(booking.status, 'CONFIRMED');
  const [first, second] = booking.passengers.map(({ seat }) => seat);
  assert.notEqual(first.number, second.number);
  assert.equal(second.berth, 'Lower');
  assert.equal(available(), 4);
});

test('a booking larger than the seats left is partly waitlisted', () => {
  book('u1', four);
  const booking = book('u2', four);
  assert.equal(booking.status, 'PARTIAL');
  assert.deepEqual(booking.passengers.map(({ status }) => status), ['CNF', 'CNF', 'WL', 'WL']);
  assert.deepEqual(booking.passengers.map((p) => p.waitlistPosition), [null, null, 1, 2]);
  assert.equal(available(), 0);
});

test('"confirmed seats only" books nothing if there are too few seats', () => {
  book('u1', four);
  assert.throws(() => book('u2', four, { confirmedOnly: true }), /Only 2 confirmed seats/);
  assert.equal(available(), 2);
});

test('bookings are refused once the waiting list is full', () => {
  for (let i = 0; i < 4; i++) book(`u${i}`, four); // 6 seats + 10 waiting.
  assert.throws(() => book('u5', [person('Asha')]), /waiting list is full/);
});

test('cancelling gives the seats to the waiting list in order', () => {
  const first = book('u1', four);
  book('u2', four);
  const waiting = book('u3', [person('Esha')]);
  railway.cancel('u1', first.pnr);
  assert.equal(railway.getBookings('u2')[0].status, 'CONFIRMED');
  assert.equal(railway.getBooking('u3', waiting.pnr).status, 'CONFIRMED');
  assert.equal(available(), 1);
  assert.throws(() => railway.cancel('u1', first.pnr), /already cancelled/);
  assert.equal(available(), 1);
});

test('cancelling a waitlisted booking moves others up', () => {
  book('u1', four);
  book('u2', [person('Asha'), person('Ben')]);
  const leaving = book('u3', [person('Asha')]);
  const staying = book('u4', [person('Asha')]);
  assert.equal(staying.passengers[0].waitlistPosition, 2);
  railway.cancel('u3', leaving.pnr);
  assert.equal(railway.getBooking('u4', staying.pnr).passengers[0].waitlistPosition, 1);
});

test('a repeated request returns the same booking', () => {
  const first = book('u1', [person('Asha')], { requestId: 'r1' });
  const second = book('u1', [person('Asha')], { requestId: 'r1' });
  assert.equal(first.pnr, second.pnr);
  assert.equal(available(), 5);
});

test('a user cannot book the same passenger twice until they cancel', () => {
  const booking = book('u1', [person('Asha')]);
  assert.throws(() => book('u1', [person(' asha ')]), /already booked/);
  book('u2', [person('Asha')]); // A different user may know another Asha.
  railway.cancel('u1', booking.pnr);
  book('u1', [person('Asha')]);
});

test('refunds follow the quota rules', () => {
  const tatkal = book('u1', [person('Asha')]);
  assert.equal(railway.cancel('u1', tatkal.pnr).refund, 0);
  const general = book('u1', [person('Asha')], { quota: 'GN' });
  assert.equal(railway.cancel('u1', general.pnr).refund, general.totalFare - 60);
});

test('dates, passengers and classes are checked', () => {
  const one = [person('Asha')];
  assert.throws(() => book('u1', one, { date: '2026-06-09' }), /in the past/);
  assert.throws(() => book('u1', one, { date: '2026-06-12' }), /only for today and tomorrow/);
  assert.throws(() => book('u1', one, { date: '2026-02-31' }), /valid journey date/);
  assert.throws(() => book('u1', one, { classCode: 'SL' }), /not available on this train/);
  assert.throws(() => book('u1', one, { classCode: '1A' }), /not available on this train/);
  assert.throws(() => book('u1', [...four, person('Esha')]), /between 1 and 4/);
  assert.throws(() => book('u1', [person('Asha'), person('Asha')]), /listed twice/);
  assert.throws(() => book('u1', [person('Asha', { age: 0 })]), /age/);
  assert.throws(() => book('u1', [person('<b>')]), /name/);
  assert.throws(() => book('u1', null), /between 1 and 4/);
  assert.equal(available(), 6);
});

test('a departed train cannot be booked or cancelled', () => {
  const booking = book('u1', [person('Asha')], { date: TODAY });
  clock = new Date(`${TODAY}T17:00:00+05:30`);
  assert.throws(() => book('u2', [person('Ben')], { date: TODAY }), /already departed/);
  assert.throws(() => railway.cancel('u1', booking.pnr), /departed/);
});

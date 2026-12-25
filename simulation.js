// Runs a rush of 500 users for one Tatkal coach on a separate practice
// railway, so real bookings are untouched.
const { createBookingSystem, BookingError } = require('./booking');

const USERS = 500;
const SEATS = 50;

// A short random delay, like requests arriving over a network.
function pause() {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
}

// Uses the same booking engine as real bookings.
async function runSafely() {
  const railway = createBookingSystem();
  const { lastTatkalDate } = railway.getCatalog();
  const results = await Promise.allSettled(
    Array.from({ length: USERS }, async (_, i) => {
      await pause();
      return railway.book({
        userId: `user${i}`, trainNumber: '12951', date: lastTatkalDate, classCode: '3A', quota: 'TQ',
        passengers: [{ name: 'Test Passenger', age: 30, gender: 'Other' }],
      }).booking.passengers[0];
    })
  );

  // "Fully booked" is expected. Anything else is a real failure.
  const failure = results.find(
    ({ status, reason }) => status === 'rejected' && !(reason instanceof BookingError)
  );
  if (failure) throw failure.reason;
  return results.filter(({ status }) => status === 'fulfilled').map(({ value }) => value);
}

// DELIBERATELY WRONG, for comparison only. The "await" between finding a free
// seat and taking it lets other users find the same seat.
async function runUnsafely() {
  const seats = Array.from({ length: SEATS }, (_, i) => ({ coach: 'B3', number: i + 1, taken: false }));
  const tickets = [];
  await Promise.all(
    Array.from({ length: USERS }, async () => {
      await pause();
      const seat = seats.find((item) => !item.taken);
      if (!seat) return;
      await pause();
      seat.taken = true;
      tickets.push({ status: 'CNF', seat });
    })
  );
  return tickets;
}

async function simulate(safe) {
  const start = performance.now();
  const passengers = await (safe ? runSafely() : runUnsafely());
  const confirmed = passengers.filter(({ status }) => status === 'CNF');
  const waitlisted = passengers.length - confirmed.length;
  const seatsUsed = new Set(confirmed.map(({ seat }) => `${seat.coach}-${seat.number}`)).size;
  return {
    users: USERS,
    seats: SEATS,
    confirmed: confirmed.length,
    waitlisted,
    turnedAway: USERS - passengers.length,
    doubleBooked: confirmed.length - seatsUsed,
    ms: Math.round(performance.now() - start),
  };
}

module.exports = { simulate };

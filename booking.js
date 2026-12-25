// The booking engine. All seats, bookings and waiting lists live in memory.
const crypto = require('crypto');
const { STATIONS, QUOTAS, CLASSES, TRAINS, getFare } = require('./trains');

const WAITLIST_LIMIT = { GN: 30, TQ: 10 };
const MAX_PASSENGERS = { GN: 6, TQ: 4 };
const BOOKING_WINDOW_DAYS = 60;
const TATKAL_WINDOW_DAYS = 1; // Tatkal is for today and tomorrow only.
const CANCELLATION_FEE = 60; // Rupees per confirmed General passenger.

// An expected problem that is safe to show to the user.
class BookingError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// ---- Dates (always Indian time, wherever the server runs) ----

function indianDate(date, addDays = 0) {
  const IST_OFFSET = 5.5 * 60 * 60 * 1000;
  return new Date(date.getTime() + IST_OFFSET + addDays * 86400000).toISOString().slice(0, 10);
}

function isRealDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

// ---- Input checks ----

function samePerson(a, b) {
  return a.name.toLowerCase() === b.name.toLowerCase() && a.age === b.age && a.gender === b.gender;
}

function readPassengers(input, quota, classCode) {
  const limit = MAX_PASSENGERS[quota];
  if (!Array.isArray(input) || input.length < 1 || input.length > limit) {
    throw new BookingError(`Add between 1 and ${limit} passengers for ${QUOTAS[quota]} quota.`, 400);
  }
  const passengers = input.map((item, index) => {
    const label = `Passenger ${index + 1}`;
    const name = typeof item?.name === 'string' ? item.name.trim().replace(/\s+/g, ' ') : '';
    const age = Number(item?.age);
    if (!/^\p{L}[\p{L} .']{1,39}$/u.test(name)) {
      throw new BookingError(`${label}: enter a name of 2 to 40 letters.`, 400);
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      throw new BookingError(`${label}: enter an age from 1 to 120.`, 400);
    }
    if (!['Male', 'Female', 'Other'].includes(item.gender)) {
      throw new BookingError(`${label}: choose a gender.`, 400);
    }
    const preference = item.preference || '';
    if (preference && !CLASSES[classCode].berths.includes(preference)) {
      throw new BookingError(`${label}: choose a berth from the list.`, 400);
    }
    return { name, age, gender: item.gender, preference, seat: null, status: 'WL' };
  });
  passengers.forEach((passenger, index) => {
    if (passengers.findIndex((other) => samePerson(other, passenger)) !== index) {
      throw new BookingError(`${passenger.name} is listed twice.`, 400);
    }
  });
  return passengers;
}

// ---- Seats ----

function createSeats(classCode, quota) {
  const { berths, coaches } = CLASSES[classCode];
  return coaches[quota].flatMap(([coach, size]) =>
    Array.from({ length: size }, (_, index) => ({
      coach,
      number: index + 1,
      berth: berths[index % berths.length],
      passenger: null,
    })));
}

function countSeats(classCode, quota) {
  return CLASSES[classCode].coaches[quota].reduce((total, [, size]) => total + size, 0);
}

function giveSeat(inventory, passenger) {
  const free = inventory.seats.filter((seat) => !seat.passenger);
  const seat = free.find((item) => item.berth === passenger.preference) || free[0];
  seat.passenger = passenger;
  passenger.seat = seat;
  passenger.status = 'CNF';
}

function countFree(inventory) {
  return inventory.seats.filter((seat) => !seat.passenger).length;
}

// ---- The booking system ----

// `now` can be replaced in tests.
function createBookingSystem({ now = () => new Date() } = {}) {
  const inventories = new Map(); // One per train, date, class and quota.
  const bookings = new Map(); // By PNR.
  const pnrByRequest = new Map(); // Spots a repeated click or retry.

  const inventoryKey = (...parts) => parts.join('|');

  function findTrain(number) {
    const train = TRAINS.find((item) => item.number === number);
    if (!train) throw new BookingError('Train not found.', 404);
    return train;
  }

  function hasDeparted(train, date) {
    return new Date(`${date}T${train.departure}:00+05:30`) <= now();
  }

  function checkJourney(date, quota) {
    if (!Object.hasOwn(QUOTAS, quota)) throw new BookingError('Choose General or Tatkal quota.', 400);
    if (!isRealDate(date)) throw new BookingError('Choose a valid journey date.', 400);
    if (date < indianDate(now())) throw new BookingError('The journey date is in the past.', 400);
    if (quota === 'TQ' && date > indianDate(now(), TATKAL_WINDOW_DAYS)) {
      throw new BookingError('Tatkal booking is open only for today and tomorrow.', 400);
    }
    if (date > indianDate(now(), BOOKING_WINDOW_DAYS)) {
      throw new BookingError(`Bookings open ${BOOKING_WINDOW_DAYS} days before the journey.`, 400);
    }
  }

  function getAvailability(train, date, classCode, quota) {
    // Untouched trains have no inventory yet, so searching uses no memory.
    const inventory = inventories.get(inventoryKey(train.number, date, classCode, quota));
    const total = countSeats(classCode, quota);
    const waiting = inventory ? inventory.waitlist.length : 0;
    return {
      total,
      available: inventory ? countFree(inventory) : total,
      waiting,
      waitlistOpen: waiting < WAITLIST_LIMIT[quota],
    };
  }

  function search({ from, to, date, quota }) {
    if (!Object.hasOwn(STATIONS, from ?? '') || !Object.hasOwn(STATIONS, to ?? '')) {
      throw new BookingError('Choose both stations from the list.', 400);
    }
    if (from === to) throw new BookingError('Choose two different stations.', 400);
    checkJourney(date, quota);

    return TRAINS
      .filter((train) => train.from === from && train.to === to)
      .map((train) => ({
        ...describeTrain(train),
        departed: hasDeparted(train, date),
        classes: train.classes
          .filter((code) => countSeats(code, quota) > 0)
          .map((code) => ({
            code,
            name: CLASSES[code].name,
            berths: [...new Set(CLASSES[code].berths)],
            fare: getFare(train, code, quota),
            ...getAvailability(train, date, code, quota),
          })),
      }));
  }

  function book({ userId, trainNumber, date, classCode, quota, passengers: input, confirmedOnly, requestId }) {
    const requestKey = `${userId}|${requestId}`;
    if (requestId && pnrByRequest.has(requestKey)) {
      return { booking: view(bookings.get(pnrByRequest.get(requestKey))), repeated: true };
    }

    const train = findTrain(trainNumber);
    checkJourney(date, quota);
    if (!train.classes.includes(classCode) || countSeats(classCode, quota) === 0) {
      throw new BookingError('This class is not available on this train.', 400);
    }
    if (hasDeparted(train, date)) throw new BookingError('This train has already departed.');
    const passengers = readPassengers(input, quota, classCode);

    // CRITICAL SECTION: check, then write.
    // This whole function is synchronous. Never add an "await" to it: Node
    // finishes it before starting another request, so no other booking can
    // take a seat between our check and our write.
    for (const other of bookings.values()) {
      if (other.userId !== userId || other.train !== train || other.date !== date) continue;
      const repeated = passengers.find((passenger) =>
        other.passengers.some((item) => item.status !== 'CAN' && samePerson(item, passenger)));
      if (repeated) {
        throw new BookingError(`${repeated.name} is already booked on this train (PNR ${other.pnr}).`);
      }
    }

    const key = inventoryKey(train.number, date, classCode, quota);
    const inventory = inventories.get(key) || { seats: createSeats(classCode, quota), waitlist: [] };
    const free = countFree(inventory);
    const toWaitlist = Math.max(0, passengers.length - free);
    if (toWaitlist > 0 && confirmedOnly) {
      throw new BookingError(`Only ${free} confirmed seats are left, so nothing was booked.`);
    }
    if (inventory.waitlist.length + toWaitlist > WAITLIST_LIMIT[quota]) {
      throw new BookingError('This train is fully booked and its waiting list is full.');
    }

    // Earlier passengers get seats first. Berth preferences are met first so
    // that someone without a preference doesn't take a wanted berth.
    const seated = passengers.slice(0, passengers.length - toWaitlist);
    seated.filter((passenger) => passenger.preference).forEach((p) => giveSeat(inventory, p));
    seated.filter((passenger) => !passenger.preference).forEach((p) => giveSeat(inventory, p));
    inventory.waitlist.push(...passengers.slice(seated.length));

    let pnr;
    do {
      pnr = String(crypto.randomInt(1000000000, 10000000000));
    } while (bookings.has(pnr));
    const booking = {
      pnr, userId, train, date, classCode, quota, passengers, inventory,
      farePerPassenger: getFare(train, classCode, quota),
      bookedAt: now().toISOString(),
      cancelledAt: null,
      refund: 0,
    };
    inventories.set(key, inventory);
    bookings.set(pnr, booking);
    if (requestId) pnrByRequest.set(requestKey, pnr);
    // END OF CRITICAL SECTION

    return { booking: view(booking), repeated: false };
  }

  function findOwn(userId, pnr) {
    const booking = bookings.get(pnr);
    // Same answer for "missing" and "someone else's", so PNRs can't be guessed.
    if (!booking || booking.userId !== userId) throw new BookingError('Booking not found.', 404);
    return booking;
  }

  // What each passenger would get back if the booking were cancelled now.
  function refundFor(booking) {
    return booking.passengers.reduce((total, { status }) => {
      if (status === 'WL') return total + booking.farePerPassenger;
      if (status !== 'CNF' || booking.quota === 'TQ') return total;
      return total + Math.max(0, booking.farePerPassenger - CANCELLATION_FEE);
    }, 0);
  }

  // Also synchronous: a freed seat goes straight to the waiting list, so a
  // new booking can never jump the queue.
  function cancel(userId, pnr) {
    const booking = findOwn(userId, pnr);
    if (booking.cancelledAt) throw new BookingError('This booking is already cancelled.');
    if (hasDeparted(booking.train, booking.date)) {
      throw new BookingError('This train has departed, so the booking can no longer be cancelled.');
    }

    const { inventory, passengers } = booking;
    booking.refund = refundFor(booking);
    booking.cancelledAt = now().toISOString();
    passengers.forEach((passenger) => {
      if (passenger.seat) passenger.seat.passenger = null;
      passenger.seat = null;
      passenger.status = 'CAN';
    });
    inventory.waitlist = inventory.waitlist.filter((passenger) => !passengers.includes(passenger));
    while (inventory.waitlist.length > 0 && countFree(inventory) > 0) {
      giveSeat(inventory, inventory.waitlist.shift());
    }
    return view(booking);
  }

  function describeTrain({ number, name, from, to, departure, arrival, arrivalDayOffset, minutes, km }) {
    return {
      number, name, departure, arrival, arrivalDayOffset, minutes, km,
      from: { code: from, name: STATIONS[from] },
      to: { code: to, name: STATIONS[to] },
    };
  }

  // The version of a booking that is sent to the browser.
  function view(booking) {
    const { pnr, train, date, classCode, quota, passengers, inventory, farePerPassenger } = booking;
    const statuses = passengers.map((passenger) => passenger.status);
    let status = 'PARTIAL';
    if (booking.cancelledAt) status = 'CANCELLED';
    else if (statuses.every((item) => item === 'CNF')) status = 'CONFIRMED';
    else if (statuses.every((item) => item === 'WL')) status = 'WAITLISTED';
    const departed = hasDeparted(train, date);
    const canCancel = !booking.cancelledAt && !departed;

    return {
      pnr, date, quota, status, departed, canCancel,
      quotaName: QUOTAS[quota],
      train: describeTrain(train),
      class: { code: classCode, name: CLASSES[classCode].name },
      passengers: passengers.map((passenger) => ({
        name: passenger.name,
        age: passenger.age,
        gender: passenger.gender,
        status: passenger.status,
        waitlistPosition: passenger.status === 'WL' ? inventory.waitlist.indexOf(passenger) + 1 : null,
        seat: passenger.seat && {
          coach: passenger.seat.coach,
          number: passenger.seat.number,
          berth: passenger.seat.berth,
        },
      })),
      farePerPassenger,
      totalFare: farePerPassenger * passengers.length,
      refund: canCancel ? refundFor(booking) : booking.refund,
      bookedAt: booking.bookedAt,
      cancelledAt: booking.cancelledAt,
    };
  }

  return {
    search,
    book,
    cancel,
    getBooking: (userId, pnr) => view(findOwn(userId, pnr)),
    getBookings: (userId) =>
      [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(view),
    getCatalog: () => ({
      stations: STATIONS,
      routes: TRAINS.map(({ from, to }) => ({ from, to })),
      classes: Object.entries(CLASSES).map(([code, { name }]) => ({ code, name })),
      quotas: QUOTAS,
      maxPassengers: MAX_PASSENGERS,
      today: indianDate(now()),
      lastTatkalDate: indianDate(now(), TATKAL_WINDOW_DAYS),
      lastDate: indianDate(now(), BOOKING_WINDOW_DAYS),
    }),
    getSummary() {
      const passengers = [...bookings.values()].flatMap((booking) => booking.passengers);
      const count = (status) => passengers.filter((item) => item.status === status).length;
      return {
        bookings: bookings.size,
        confirmed: count('CNF'),
        waitlisted: count('WL'),
        cancelled: count('CAN'),
      };
    },
    reset() {
      inventories.clear();
      bookings.clear();
      pnrByRequest.clear();
    },
  };
}

module.exports = { createBookingSystem, BookingError, WAITLIST_LIMIT };

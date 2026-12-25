const crypto = require('crypto');
const path = require('path');
const express = require('express');
const { createAuth } = require('./auth');
const { createBookingSystem, BookingError } = require('./booking');
const { simulate } = require('./simulation');

function hash(text) {
  return crypto.createHash('sha256').update(text).digest();
}

function readSessionToken(req) {
  return /(?:^|;\s*)session=([a-f0-9]{64})/.exec(req.get('cookie') || '')?.[1];
}

function createApp({ adminPassword, secureCookies = false }) {
  const auth = createAuth();
  const railway = createBookingSystem();
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/' };

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  function requireUser(req, res, next) {
    req.user = auth.getUser(readSessionToken(req));
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
    next();
  }

  // Admin requests send the header "Authorization: Bearer <password>".
  function requireAdmin(req, res, next) {
    const given = (req.get('authorization') || '').replace(/^Bearer /, '');
    // Constant-time comparison, so response time doesn't leak the password.
    if (!crypto.timingSafeEqual(hash(given), hash(adminPassword))) {
      return res.status(403).json({ error: 'Wrong admin password.' });
    }
    next();
  }

  function sendSession(res, status, { token, user }) {
    res.cookie('session', token, cookieOptions).status(status).json({ user });
  }

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // ---- Accounts ----

  app.post('/api/auth/register', async (req, res) => {
    sendSession(res, 201, await auth.register(req.body));
  });

  app.post('/api/auth/login', async (req, res) => {
    sendSession(res, 200, await auth.login(req.body));
  });

  app.post('/api/auth/guest', (req, res) => {
    sendSession(res, 201, auth.loginAsGuest());
  });

  app.post('/api/auth/logout', (req, res) => {
    auth.logout(readSessionToken(req));
    res.clearCookie('session', cookieOptions).json({ user: null });
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({ user: auth.getUser(readSessionToken(req)) });
  });

  // ---- Trains and bookings ----

  app.get('/api/catalog', (req, res) => {
    res.json(railway.getCatalog());
  });

  app.get('/api/trains', (req, res) => {
    res.json(railway.search(req.query));
  });

  app.post('/api/bookings', requireUser, (req, res) => {
    const { trainNumber, date, classCode, quota, passengers, confirmedOnly, requestId } = req.body || {};
    const { booking, repeated } = railway.book({
      userId: req.user.userId, trainNumber, date, classCode, quota, passengers,
      confirmedOnly: confirmedOnly === true,
      requestId: typeof requestId === 'string' ? requestId.slice(0, 64) : '',
    });
    res.status(repeated ? 200 : 201).json(booking);
  });

  app.get('/api/bookings', requireUser, (req, res) => {
    res.json(railway.getBookings(req.user.userId));
  });

  app.get('/api/bookings/:pnr', requireUser, (req, res) => {
    res.json(railway.getBooking(req.user.userId, req.params.pnr));
  });

  app.post('/api/bookings/:pnr/cancel', requireUser, (req, res) => {
    res.json(railway.cancel(req.user.userId, req.params.pnr));
  });

  // ---- Demo and admin ----

  // One at a time, because each run keeps the server busy.
  let simulating = false;
  app.post('/api/simulate', requireUser, async (req, res) => {
    if (simulating) {
      return res.status(429).json({ error: 'A simulation is already running. Try again soon.' });
    }
    simulating = true;
    try {
      res.json(await simulate(req.body?.safe !== false));
    } finally {
      simulating = false;
    }
  });

  function getSummary() {
    return { users: auth.countUsers(), ...railway.getSummary() };
  }

  app.get('/api/admin/summary', requireAdmin, (req, res) => {
    res.json(getSummary());
  });

  app.post('/api/admin/reset', requireAdmin, (req, res) => {
    railway.reset();
    res.json(getSummary());
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'No such API endpoint.' });
  });

  // Express recognises an error handler by its four parameters.
  app.use((error, req, res, next) => {
    if (error instanceof BookingError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'Invalid request.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}

module.exports = { createApp };

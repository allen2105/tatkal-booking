// Accounts and login sessions, kept in memory.
const crypto = require('crypto');
const { promisify } = require('util');
const { BookingError } = require('./booking');

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 12 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function publicUser({ userId, name, email }) {
  return { userId, name, email };
}

function createAuth() {
  const users = new Map(); // By lowercase user ID.
  const sessions = new Map(); // By token.

  function findUser(identifier) {
    return users.get(identifier) || [...users.values()].find((user) => user.email === identifier);
  }

  function startSession(user) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { user, expiresAt: Date.now() + SESSION_MS });
    return { token, user: publicUser(user) };
  }

  function checkIsFree(userId, email) {
    if (users.has(userId)) throw new BookingError('That user ID is taken. Try another.');
    if (findUser(email)) throw new BookingError('An account with this email already exists. Sign in instead.');
  }

  async function register(input) {
    const userId = clean(input?.userId).toLowerCase();
    const name = clean(input?.name);
    const email = clean(input?.email).toLowerCase();
    const password = input?.password;
    if (!/^[a-z0-9_]{4,20}$/.test(userId)) {
      throw new BookingError('Use 4 to 20 letters, numbers or underscores for the user ID.', 400);
    }
    if (name.length < 2 || name.length > 40) throw new BookingError('Enter your full name.', 400);
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      throw new BookingError('Enter a valid email address.', 400);
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 100) {
      throw new BookingError('Use a password of 8 to 100 characters.', 400);
    }

    checkIsFree(userId, email);
    const salt = crypto.randomBytes(16);
    const passwordHash = await scrypt(password, salt, 64);
    // Check again: someone may have taken the ID during the "await" above.
    checkIsFree(userId, email);

    const user = { userId, name, email, salt, passwordHash };
    users.set(userId, user);
    return startSession(user);
  }

  async function login(input) {
    const user = findUser(clean(input?.identifier).toLowerCase());
    const password = typeof input?.password === 'string' ? input.password.slice(0, 100) : '';
    // Hash even when there is no such user, so timing doesn't reveal it.
    const hash = await scrypt(password, user?.salt || 'no-such-user', 64);
    if (!user?.passwordHash || !crypto.timingSafeEqual(hash, user.passwordHash)) {
      throw new BookingError('Wrong user ID, email or password.', 401);
    }
    return startSession(user);
  }

  // A private temporary account, for visitors who just want to look around.
  function loginAsGuest() {
    const userId = `guest_${crypto.randomBytes(5).toString('hex')}`;
    const user = { userId, name: 'Guest', email: '' };
    users.set(userId, user);
    return startSession(user);
  }

  function getUser(token) {
    const session = sessions.get(token);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      sessions.delete(token);
      return null;
    }
    return publicUser(session.user);
  }

  return {
    register, login, loginAsGuest, getUser,
    logout: (token) => sessions.delete(token),
    countUsers: () => users.size,
  };
}

module.exports = { createAuth };

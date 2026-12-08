const crypto = require('crypto');
const { promisify } = require('util');

const {
  createSession,
  findSession,
  deleteSession,
} = require('./db');

const scrypt = promisify(crypto.scrypt);

const SESSION_COOKIE = 'sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const KEY_LENGTH = 64;


// scrypt is built into Node and is designed to be slow and memory-hungry,
// which makes password guessing expensive. Each password gets its own salt.
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = await scrypt(password, salt, expected.length);

  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

function buildSessionCookie(token, { secure = false, maxAgeSeconds = SESSION_TTL_MS / 1000 } = {}) {
  // HttpOnly: JavaScript on the page cannot read it (limits XSS damage).
  // SameSite=Lax: not sent on cross-site POSTs (limits CSRF).
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function buildClearCookie({ secure = false } = {}) {
  return buildSessionCookie('', { secure, maxAgeSeconds: 0 });
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function startSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  createSession(hashToken(token), userId, expiresAt);
  return { token, maxAgeSeconds: SESSION_TTL_MS / 1000 };
}

function getUserFromRequest(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;

  const hash = hashToken(token);
  const session = findSession(hash);
  if (!session) return null;

  if (new Date(session.expires_at) <= new Date()) {
    deleteSession(hash);
    return null;
  }
  return { id: session.user_id, username: session.username };
}

function endSession(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) deleteSession(hashToken(token));
}

module.exports = {
  hashPassword,
  verifyPassword,
  parseCookies,
  buildSessionCookie,
  buildClearCookie,
  startSession,
  getUserFromRequest,
  endSession,
};

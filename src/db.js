const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

// DATA_DIR lets a host point the database at a persistent disk or volume.
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'shortener.db'));
db.pragma('journal_mode = WAL');

// ---- Schema ----------------------------------------------------------------
// UNIQUE on "code" also creates an index, so redirect lookups stay fast.
db.exec(`
  CREATE TABLE IF NOT EXISTS urls (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE,
    long_url   TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Databases from earlier days do not have the newer columns, so add whatever
// is missing. Safe to run on every start.
function addColumnIfMissing(table, column, definition) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!existing.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// Days 4-5
addColumnIfMissing('urls', 'clicks', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('urls', 'last_clicked_at', 'TEXT');
addColumnIfMissing('urls', 'expires_at', 'TEXT');
addColumnIfMissing('urls', 'is_custom', 'INTEGER NOT NULL DEFAULT 0');
// Days 6-7: which account owns the link (NULL = created while logged out)
addColumnIfMissing('urls', 'user_id', 'INTEGER');

db.exec('CREATE INDEX IF NOT EXISTS idx_urls_long_url ON urls (long_url)');
db.exec('CREATE INDEX IF NOT EXISTS idx_urls_user ON urls (user_id)');

// One row per visit. The counter on "urls" is the fast path for totals;
// this table keeps the detail (referrer, user agent, daily counts).
db.exec(`
  CREATE TABLE IF NOT EXISTS click_events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL,
    clicked_at TEXT NOT NULL,
    referrer   TEXT,
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_click_events_code ON click_events (code);
`);

// Usernames are case-insensitive: "Mahira" and "mahira" are the same account.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Only a hash of the session token is stored, so a leaked database
// cannot be used to log in as someone.
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
`);

// ---- URL queries -----------------------------------------------------------
const URL_COLUMNS =
  'code, long_url, created_at, clicks, last_clicked_at, expires_at, is_custom, user_id';

const insertStmt = db.prepare(
  'INSERT INTO urls (code, long_url, is_custom, expires_at, user_id) VALUES (?, ?, ?, ?, ?)'
);
const findStmt = db.prepare(`SELECT ${URL_COLUMNS} FROM urls WHERE code = ?`);

// "user_id IS ?" matches NULL when no user is given, so logged-out visitors
// only reuse logged-out links, and each account only reuses its own links.
const findExistingStmt = db.prepare(
  `SELECT ${URL_COLUMNS} FROM urls
   WHERE long_url = ? AND is_custom = 0 AND expires_at IS NULL AND user_id IS ?
   ORDER BY id LIMIT 1`
);

const listForUserStmt = db.prepare(
  `SELECT ${URL_COLUMNS} FROM urls WHERE user_id = ? ORDER BY id DESC LIMIT 200`
);
const deleteUrlStmt = db.prepare('DELETE FROM urls WHERE code = ? AND user_id = ?');
const deleteEventsStmt = db.prepare('DELETE FROM click_events WHERE code = ?');

const bumpClicksStmt = db.prepare(
  'UPDATE urls SET clicks = clicks + 1, last_clicked_at = ? WHERE code = ?'
);
const insertEventStmt = db.prepare(
  'INSERT INTO click_events (code, clicked_at, referrer, user_agent) VALUES (?, ?, ?, ?)'
);
const topReferrersStmt = db.prepare(
  `SELECT referrer, COUNT(*) AS count
   FROM click_events
   WHERE code = ? AND referrer IS NOT NULL AND referrer != ''
   GROUP BY referrer
   ORDER BY count DESC
   LIMIT 5`
);
// clicked_at is an ISO string, so its first 10 characters are the UTC date.
const dailyClicksStmt = db.prepare(
  `SELECT substr(clicked_at, 1, 10) AS day, COUNT(*) AS count
   FROM click_events
   WHERE code = ? AND clicked_at >= ?
   GROUP BY day
   ORDER BY day`
);

function insertUrl({ code, longUrl, isCustom = false, expiresAt = null, userId = null }) {
  return insertStmt.run(code, longUrl, isCustom ? 1 : 0, expiresAt, userId);
}

function findByCode(code) {
  return findStmt.get(code);
}

function findExistingForUrl(longUrl, userId = null) {
  return findExistingStmt.get(longUrl, userId);
}

function listUrlsForUser(userId) {
  return listForUserStmt.all(userId);
}

// Deletes the link and its click history, but only if this user owns it.
// Returns true when something was deleted.
const deleteUrlForUser = db.transaction((code, userId) => {
  const result = deleteUrlStmt.run(code, userId);
  if (result.changes === 0) return false;
  deleteEventsStmt.run(code);
  return true;
});

const clip = (value, max) => (value ? String(value).slice(0, max) : null);

const recordClick = db.transaction((code, referrer, userAgent) => {
  const now = new Date().toISOString();
  bumpClicksStmt.run(now, code);
  insertEventStmt.run(code, now, clip(referrer, 512), clip(userAgent, 512));
});

function getTopReferrers(code) {
  return topReferrersStmt.all(code);
}

function getDailyClicks(code, sinceIso) {
  return dailyClicksStmt.all(code, sinceIso);
}

const createUserStmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
const findUserStmt = db.prepare(
  'SELECT id, username, password_hash FROM users WHERE username = ?'
);
const createSessionStmt = db.prepare(
  'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
);
const findSessionStmt = db.prepare(
  `SELECT s.user_id, s.expires_at, u.username
   FROM sessions s JOIN users u ON u.id = s.user_id
   WHERE s.token_hash = ?`
);
const deleteSessionStmt = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
const purgeSessionsStmt = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

function createUser(username, passwordHash) {
  return Number(createUserStmt.run(username, passwordHash).lastInsertRowid);
}
function findUserByUsername(username) {
  return findUserStmt.get(username);
}
function createSession(tokenHash, userId, expiresAtIso) {
  createSessionStmt.run(tokenHash, userId, expiresAtIso);
}
function findSession(tokenHash) {
  return findSessionStmt.get(tokenHash);
}
function deleteSession(tokenHash) {
  deleteSessionStmt.run(tokenHash);
}
function purgeExpiredSessions(nowIso = new Date().toISOString()) {
  return purgeSessionsStmt.run(nowIso).changes;
}

module.exports = {
  insertUrl,
  findByCode,
  findExistingForUrl,
  listUrlsForUser,
  deleteUrlForUser,
  recordClick,
  getTopReferrers,
  getDailyClicks,
  createUser,
  findUserByUsername,
  createSession,
  findSession,
  deleteSession,
  purgeExpiredSessions,
};

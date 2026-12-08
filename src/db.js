const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'shortener.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS urls (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE,
    long_url   TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function addColumnIfMissing(table, column, definition) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!existing.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

addColumnIfMissing('urls', 'clicks', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('urls', 'last_clicked_at', 'TEXT');
addColumnIfMissing('urls', 'expires_at', 'TEXT');
addColumnIfMissing('urls', 'is_custom', 'INTEGER NOT NULL DEFAULT 0');

db.exec('CREATE INDEX IF NOT EXISTS idx_urls_long_url ON urls (long_url)');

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

const insertStmt = db.prepare(
  'INSERT INTO urls (code, long_url, is_custom, expires_at) VALUES (?, ?, ?, ?)'
);

const findStmt = db.prepare(
  `SELECT code, long_url, created_at, clicks, last_clicked_at, expires_at, is_custom
   FROM urls WHERE code = ?`
);

const findExistingStmt = db.prepare(
  `SELECT code, long_url, created_at, clicks, last_clicked_at, expires_at, is_custom
   FROM urls
   WHERE long_url = ? AND is_custom = 0 AND expires_at IS NULL
   ORDER BY id LIMIT 1`
);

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

function insertUrl({ code, longUrl, isCustom = false, expiresAt = null }) {
  return insertStmt.run(code, longUrl, isCustom ? 1 : 0, expiresAt);
}

function findByCode(code) {
  return findStmt.get(code);
}

function findExistingForUrl(longUrl) {
  return findExistingStmt.get(longUrl);
}

const clip = (value, max) => (value ? String(value).slice(0, max) : null);

// Counter and event row are written together or not at all.
const recordClick = db.transaction((code, referrer, userAgent) => {
  const now = new Date().toISOString();
  bumpClicksStmt.run(now, code);
  insertEventStmt.run(code, now, clip(referrer, 512), clip(userAgent, 512));
});

function getTopReferrers(code) {
  return topReferrersStmt.all(code);
}

module.exports = { insertUrl, findByCode, findExistingForUrl, recordClick, getTopReferrers };

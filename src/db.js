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

const insertStmt = db.prepare('INSERT INTO urls (code, long_url) VALUES (?, ?)');
const findStmt = db.prepare('SELECT code, long_url, created_at FROM urls WHERE code = ?');

function insertUrl(code, longUrl) {
  return insertStmt.run(code, longUrl);
}

function findByCode(code) {
  return findStmt.get(code);
}

module.exports = { insertUrl, findByCode };

// Integration tests: start the real server on a temporary database and call its API.
// Run with:  npm test      (needs Node 18.14 or newer)
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 4000 + Math.floor(Math.random() * 900);
const BASE = `http://localhost:${PORT}`;
const ROOT = path.join(__dirname, '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shortener-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, { body, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let payload;
    if (raw !== undefined) { payload = raw; h['content-type'] = 'application/json'; }
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of set) { const kv = c.split(';')[0]; this.cookie = kv.endsWith('=') ? '' : kv; }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, text, json, setCookie: set };
  }
}
let passed = 0;
const ok = (name, cond) => { assert.ok(cond, 'FAILED: ' + name); passed++; console.log('  ok  ' + name); };

(async () => {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), BASE_URL: BASE, DATA_DIR, RATE_LIMIT_MAX: '1000' },
  });
  let log = ''; server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
  try {
    for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/health'); break; } catch { await sleep(100); } }

    const anon = new Client();
    console.log('basics');
    let r = await anon.req('GET', '/health'); ok('health 200', r.status === 200 && r.json.status === 'ok');
    r = await anon.req('GET', '/'); ok('index page served', r.status === 200 && r.text.includes('Paste a long link'));
    for (const p of ['/login', '/dashboard', '/stats/anything', '/nav.js', '/style.css'])
      { r = await anon.req('GET', p); ok(`${p} served (200)`, r.status === 200); }
    r = await anon.req('GET', '/api/nope'); ok('unknown /api path -> JSON 404', r.status === 404 && r.json && r.json.error);
    r = await anon.req('GET', '/doesnotexist1'); ok('unknown code -> 404 page', r.status === 404 && r.text.includes('does not exist'));
    r = await anon.req('POST', '/api/shorten', { raw: '{bad json' }); ok('malformed JSON -> 400 JSON', r.status === 400 && /JSON/.test(r.json.error));

    console.log('anonymous shorten + redirect + stats');
    r = await anon.req('POST', '/api/shorten', { body: { url: 'https://example.com/anon-page' } });
    ok('create 201', r.status === 201 && /^[0-9A-Za-z]{7}$/.test(r.json.code));
    const anonCode = r.json.code;
    r = await anon.req('POST', '/api/shorten', { body: { url: 'example.com/anon-page' } });
    ok('same URL (normalised) reused: 200 existing, same code', r.status === 200 && r.json.existing === true && r.json.code === anonCode);
    r = await anon.req('GET', '/' + anonCode, { headers: { referer: 'https://google.com/q', 'user-agent': 'test' } });
    ok('redirect 302 to target', r.status === 302 && r.headers.get('location') === 'https://example.com/anon-page');
    r = await anon.req('GET', '/api/stats/' + anonCode);
    ok('anonymous link stats are public; 1 click', r.status === 200 && r.json.clicks === 1);
    ok('daily clicks has 14 days, today = 1', r.json.dailyClicks.length === 14 && r.json.dailyClicks[13].count === 1 && r.json.dailyClicks[0].count === 0);
    ok('top referrer recorded', r.json.topReferrers[0].referrer === 'https://google.com/q');
    r = await anon.req('HEAD', '/' + anonCode); r = await anon.req('GET', '/api/stats/' + anonCode);
    ok('HEAD request not counted', r.json.clicks === 1);

    console.log('cache');
    // second redirect should come from cache but still count
    await anon.req('GET', '/' + anonCode); r = await anon.req('GET', '/api/stats/' + anonCode);
    ok('cached redirect still counts clicks (2)', r.json.clicks === 2);

    console.log('alias / expiry / validation');
    r = await anon.req('POST', '/api/shorten', { body: { url: 'https://example.com/a', alias: 'demo-link' } }); ok('alias 201', r.status === 201 && r.json.code === 'demo-link');
    r = await anon.req('POST', '/api/shorten', { body: { url: 'https://example.com/b', alias: 'demo-link' } }); ok('alias taken 409', r.status === 409);
    for (const a of ['dashboard', 'login', 'stats', '404', 'api'])
      { r = await anon.req('POST', '/api/shorten', { body: { url: 'https://example.com/c', alias: a } }); ok(`reserved alias "${a}" -> 400`, r.status === 400); }
    r = await anon.req('POST', '/api/shorten', { body: { url: 'http://localhost:3999/x' } }); ok('self-link blocked 400', r.status === 400);
    r = await anon.req('POST', '/api/shorten', { body: { url: 'https://example.com/exp', expiresInHours: 0.0004 } });
    ok('expiring link created', r.status === 201 && r.json.expiresAt);
    const expCode = r.json.code;
    r = await anon.req('GET', '/' + expCode); ok('not yet expired -> 302', r.status === 302);
    await sleep(1800);
    r = await anon.req('GET', '/' + expCode); ok('expired (even though cached) -> 410', r.status === 410 && r.text.includes('expired'));

    console.log('accounts');
    const alice = new Client(); const bob = new Client();
    r = await alice.req('POST', '/api/register', { body: { username: 'ab', password: 'longenough1' } }); ok('short username 400', r.status === 400);
    r = await alice.req('POST', '/api/register', { body: { username: 'alice', password: 'short' } }); ok('short password 400', r.status === 400);
    r = await alice.req('POST', '/api/register', { body: { username: 'alice', password: 'correct horse' } });
    ok('register 201 + cookie', r.status === 201 && r.setCookie.length === 1);
    ok('cookie is HttpOnly + SameSite=Lax', /HttpOnly/.test(r.setCookie[0]) && /SameSite=Lax/.test(r.setCookie[0]));
    ok('response never contains the password/hash', !/password|scrypt/.test(r.text));
    r = await bob.req('POST', '/api/register', { body: { username: 'ALICE', password: 'whatever123' } }); ok('duplicate username (case-insensitive) 409', r.status === 409);
    r = await alice.req('GET', '/api/me'); ok('/api/me returns alice', r.json.user && r.json.user.username === 'alice');
    r = await bob.req('GET', '/api/me'); ok('/api/me anonymous -> null', r.json.user === null);
    r = await bob.req('GET', '/api/links'); ok('links requires login (401)', r.status === 401);
    r = await bob.req('POST', '/api/login', { body: { username: 'alice', password: 'wrong password' } }); ok('wrong password 401', r.status === 401 && r.json.error === 'Wrong username or password.');
    r = await bob.req('POST', '/api/login', { body: { username: 'nobody', password: 'wrong password' } }); ok('unknown user: same 401 message', r.status === 401 && r.json.error === 'Wrong username or password.');
    r = await bob.req('POST', '/api/register', { body: { username: 'bob', password: 'bobs password' } }); ok('bob registered', r.status === 201);
    const Database = require('better-sqlite3');
    const db = new Database(path.join(DATA_DIR, 'shortener.db'));
    const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('alice');
    ok('password stored as scrypt hash', row.password_hash.startsWith('scrypt$') && !row.password_hash.includes('correct horse'));
    const sess = db.prepare('SELECT token_hash FROM sessions').all();
    ok('sessions store hashes (64 hex), not the cookie token', sess.every((s) => /^[0-9a-f]{64}$/.test(s.token_hash)) && !alice.cookie.includes(sess[0].token_hash));

    console.log('ownership');
    r = await alice.req('POST', '/api/shorten', { body: { url: 'https://example.com/anon-page' } });
    ok('alice shortening same URL as anon gets her OWN new link (201)', r.status === 201 && r.json.code !== anonCode);
    const aliceCode = r.json.code;
    r = await alice.req('POST', '/api/shorten', { body: { url: 'https://example.com/anon-page' } });
    ok('alice again -> her existing link (200)', r.status === 200 && r.json.code === aliceCode && r.json.existing);
    r = await alice.req('POST', '/api/shorten', { body: { url: 'https://example.com/alice-alias', alias: 'alice-site' } }); ok('alice alias 201', r.status === 201);
    r = await alice.req('GET', '/api/links');
    ok('alice sees exactly her 2 links', r.status === 200 && r.json.links.length === 2 && r.json.links.map((l) => l.code).sort().join() === [aliceCode, 'alice-site'].sort().join());
    r = await bob.req('GET', '/api/links'); ok('bob sees none of them', r.json.links.length === 0);
    await anon.req('GET', '/' + aliceCode);
    r = await anon.req('GET', '/api/stats/' + aliceCode); ok('owned link stats hidden from anonymous (404)', r.status === 404);
    r = await bob.req('GET', '/api/stats/' + aliceCode); ok('owned link stats hidden from other users (404)', r.status === 404);
    r = await alice.req('GET', '/api/stats/' + aliceCode); ok('owner can see stats', r.status === 200 && r.json.clicks === 1);

    console.log('delete + cache invalidation');
    r = await anon.req('GET', '/alice-site'); ok('alias works before delete (302, now cached)', r.status === 302);
    r = await bob.req('DELETE', '/api/links/alice-site'); ok('other user cannot delete (404)', r.status === 404);
    r = await anon.req('DELETE', '/api/links/alice-site'); ok('anonymous cannot delete (401)', r.status === 401);
    r = await anon.req('GET', '/alice-site'); ok('still works after failed deletes', r.status === 302);
    r = await alice.req('DELETE', '/api/links/alice-site'); ok('owner delete 200', r.status === 200);
    r = await anon.req('GET', '/alice-site'); ok('redirect is gone immediately -> 404 (cache invalidated)', r.status === 404);
    const orphan = db.prepare("SELECT COUNT(*) c FROM click_events WHERE code = 'alice-site'").get().c;
    ok('click history deleted with the link', orphan === 0);
    r = await alice.req('DELETE', '/api/links/alice-site'); ok('deleting twice -> 404', r.status === 404);
    r = await alice.req('DELETE', '/api/links/' + anonCode); ok("cannot delete an anonymous link (404)", r.status === 404);

    console.log('QR');
    r = await anon.req('GET', '/api/qr/' + aliceCode);
    ok('QR is SVG and encodes the short URL', r.status === 200 && /image\/svg\+xml/.test(r.headers.get('content-type')) && r.text.includes(`${BASE}/${aliceCode}`));
    r = await anon.req('GET', '/api/qr/' + aliceCode + '?download=1'); ok('QR download header', /attachment; filename="[^"]+-qr\.svg"/.test(r.headers.get('content-disposition') || ''));
    r = await anon.req('GET', '/api/qr/nopenope1'); ok('QR for unknown code 404', r.status === 404);

    console.log('logout');
    r = await alice.req('POST', '/api/logout'); ok('logout 200 and cookie cleared', r.status === 200 && alice.cookie === '');
    r = await alice.req('GET', '/api/me'); ok('after logout: not logged in', r.json.user === null);
    r = await bob.req('POST', '/api/login', { body: { username: 'alice', password: 'correct horse' } });
    ok('login works again (200)', r.status === 200 && r.json.user.username === 'alice');
    // expired session
    const before = db.prepare('SELECT COUNT(*) c FROM sessions').get().c;
    db.exec("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'");
    r = await bob.req('GET', '/api/me'); ok('expired session rejected', r.json.user === null);
    ok('that expired session row was removed on use', db.prepare('SELECT COUNT(*) c FROM sessions').get().c === before - 1);
    process.env.DATA_DIR = DATA_DIR;
    const dbmod = require('../src/db.js');
    const purged = dbmod.purgeExpiredSessions();
    ok('purge removes the remaining expired sessions', purged === before - 1 && db.prepare('SELECT COUNT(*) c FROM sessions').get().c === 0);

    console.log(`\nALL ${passed} INTEGRATION CHECKS PASSED`);
  } catch (e) {
    console.error('\n' + e.message); console.error('--- server log ---\n' + log); process.exitCode = 1;
  } finally { server.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); }
})();

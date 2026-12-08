require('dotenv').config();

const express = require('express');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const path = require('path');

const {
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
  purgeExpiredSessions,
} = require('./src/db');
const { generateCode } = require('./src/code');
const {
  validateUrl,
  validateAlias,
  validateExpiry,
  validateUsername,
  validatePassword,
  isExpired,
} = require('./src/validate');
const {
  hashPassword,
  verifyPassword,
  buildSessionCookie,
  buildClearCookie,
  startSession,
  getUserFromRequest,
  endSession,
} = require('./src/auth');
const { LRUCache } = require('./src/cache');
const { dailyCutoff, fillDailyClicks } = require('./src/stats');

const PORT = process.env.PORT || 3000;
// RENDER_EXTERNAL_URL is set automatically on Render, so it works with no setup.
const BASE_URL = (
  process.env.BASE_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  `http://localhost:${PORT}`
).replace(/\/+$/, '');
const OWN_HOST = new URL(BASE_URL).host;
const SECURE_COOKIES = BASE_URL.startsWith('https://');

const MAX_ATTEMPTS = 5;
const STATS_DAYS = 14;
// Matches generated codes (7 chars) and custom aliases (3-30 chars).
const CODE_PATTERN = /^[0-9A-Za-z_-]{3,30}$/;

// Redirect lookups are the hot path (read-heavy), so keep recent ones in memory.
const redirectCache = new LRUCache(1000, 60 * 1000);

const app = express();

// Behind a proxy (Render, Railway, Nginx) the real client IP is in
// X-Forwarded-For. Set TRUST_PROXY=1 there so rate limiting sees real IPs.
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
}

app.use(express.json({ limit: '10kb' }));
// extensions: ['html'] lets /login serve login.html, /dashboard serve dashboard.html
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const limiterOptions = {
  standardHeaders: 'draft-7', // sends RateLimit-* and Retry-After headers
  legacyHeaders: false,
};

const shortenLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_MAX) || 30,
  message: { error: 'Too many links created. Try again in a few minutes.' },
});

// Failed logins count, successful ones do not, so normal use is never blocked.
const loginLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: { error: 'Too many login attempts. Try again in a few minutes.' },
});

const registerLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: { error: 'Too many accounts created from this network. Try again later.' },
});

const page = (name) => path.join(__dirname, 'public', name);
const isUniqueViolation = (err) => err && err.code === 'SQLITE_CONSTRAINT_UNIQUE';
const shortUrlFor = (code) => `${BASE_URL}/${code}`;

const toResponse = (row, extra = {}) => ({
  code: row.code,
  shortUrl: shortUrlFor(row.code),
  longUrl: row.long_url,
  expiresAt: row.expires_at || null,
  ...extra,
});

function sendSession(res, userId) {
  const { token, maxAgeSeconds } = startSession(userId);
  res.set('Set-Cookie', buildSessionCookie(token, { secure: SECURE_COOKIES, maxAgeSeconds }));
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Log in to do that.' });
  return next();
}

// Insert-and-retry: the UNIQUE constraint is the real collision check,
// even when two requests arrive at the same moment.
function createGeneratedUrl(longUrl, expiresAt, userId) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = generateCode();
    try {
      insertUrl({ code, longUrl, isCustom: false, expiresAt, userId });
      return code;
    } catch (err) {
      if (isUniqueViolation(err)) continue; // collision, try a new code
      throw err;
    }
  }
  throw new Error('Could not generate a unique code');
}

// Cache first, database on a miss. Stats read the database directly
// so click counts are never stale.
function lookupForRedirect(code) {
  let row = redirectCache.get(code);
  if (!row) {
    row = findByCode(code);
    if (row) redirectCache.set(code, row);
  }
  return row;
}

app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Work out who is logged in for every API request.
app.use('/api', (req, res, next) => {
  req.user = getUserFromRequest(req);
  next();
});

// ---- Accounts --------------------------------------------------------------
// Dummy hash so a missing username takes as long to reject as a wrong password.
let dummyHashPromise;
const getDummyHash = () => {
  dummyHashPromise = dummyHashPromise || hashPassword('not-a-real-password');
  return dummyHashPromise;
};

app.post('/api/register', registerLimiter, async (req, res) => {
  const body = req.body || {};

  const usernameResult = validateUsername(body.username);
  if (!usernameResult.ok) return res.status(400).json({ error: usernameResult.error });

  const passwordResult = validatePassword(body.password);
  if (!passwordResult.ok) return res.status(400).json({ error: passwordResult.error });

  try {
    const passwordHash = await hashPassword(passwordResult.password);

    let userId;
    try {
      userId = createUser(usernameResult.username, passwordHash);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return res.status(409).json({ error: 'That username is taken.' });
      }
      throw err;
    }

    sendSession(res, userId);
    return res.status(201).json({ user: { username: usernameResult.username } });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
});

app.post('/api/login', loginLimiter, async (req, res) => {
  const body = req.body || {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const wrong = () => res.status(401).json({ error: 'Wrong username or password.' });

  if (!username || !password) return wrong();

  try {
    const user = findUserByUsername(username);
    const ok = user
      ? await verifyPassword(password, user.password_hash)
      : (await verifyPassword(password, await getDummyHash()), false);
    if (!ok) return wrong();

    sendSession(res, user.id);
    return res.json({ user: { username: user.username } });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
});

app.post('/api/logout', (req, res) => {
  endSession(req);
  res.set('Set-Cookie', buildClearCookie({ secure: SECURE_COOKIES }));
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  res.json({ user: req.user ? { username: req.user.username } : null });
});

// ---- Links -----------------------------------------------------------------
app.post('/api/shorten', shortenLimiter, (req, res) => {
  const body = req.body || {};

  const urlResult = validateUrl(body.url, OWN_HOST);
  if (!urlResult.ok) return res.status(400).json({ error: urlResult.error });

  const aliasResult = validateAlias(body.alias);
  if (!aliasResult.ok) return res.status(400).json({ error: aliasResult.error });

  const expiryResult = validateExpiry(body.expiresInHours);
  if (!expiryResult.ok) return res.status(400).json({ error: expiryResult.error });

  const longUrl = urlResult.url;
  const alias = aliasResult.alias;
  const expiresAt = expiryResult.expiresAt;
  const userId = req.user ? req.user.id : null;

  try {
    // Custom alias: use exactly what the user asked for, or say it is taken.
    if (alias) {
      try {
        insertUrl({ code: alias, longUrl, isCustom: true, expiresAt, userId });
      } catch (err) {
        if (isUniqueViolation(err)) {
          return res.status(409).json({ error: 'That alias is already taken. Try another one.' });
        }
        throw err;
      }
      return res.status(201).json(toResponse({ code: alias, long_url: longUrl, expires_at: expiresAt }));
    }

    // Plain request (no alias, no expiry): reuse this user's existing short link.
    if (!expiresAt) {
      const existing = findExistingForUrl(longUrl, userId);
      if (existing) return res.status(200).json(toResponse(existing, { existing: true }));
    }

    const code = createGeneratedUrl(longUrl, expiresAt, userId);
    return res.status(201).json(toResponse({ code, long_url: longUrl, expires_at: expiresAt }));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
});

app.get('/api/links', requireAuth, (req, res) => {
  const links = listUrlsForUser(req.user.id).map((row) => ({
    code: row.code,
    shortUrl: shortUrlFor(row.code),
    longUrl: row.long_url,
    clicks: row.clicks,
    createdAt: row.created_at,
    lastClickedAt: row.last_clicked_at,
    expiresAt: row.expires_at,
    expired: isExpired(row.expires_at),
  }));
  res.json({ links });
});

app.delete('/api/links/:code', requireAuth, (req, res) => {
  const { code } = req.params;
  const deleted = CODE_PATTERN.test(code) && deleteUrlForUser(code, req.user.id);
  if (!deleted) return res.status(404).json({ error: 'Link not found.' });

  redirectCache.delete(code); // otherwise the old target would keep working for up to a minute
  return res.json({ ok: true });
});

// Links with an owner can only be viewed by that owner. Links made while
// logged out have no owner, so their stats stay public.
app.get('/api/stats/:code', (req, res) => {
  const row = CODE_PATTERN.test(req.params.code) ? findByCode(req.params.code) : null;
  const allowed = row && (row.user_id === null || (req.user && req.user.id === row.user_id));
  if (!allowed) return res.status(404).json({ error: 'Link not found.' });

  return res.json({
    code: row.code,
    shortUrl: shortUrlFor(row.code),
    longUrl: row.long_url,
    clicks: row.clicks,
    lastClickedAt: row.last_clicked_at,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    expired: isExpired(row.expires_at),
    topReferrers: getTopReferrers(row.code),
    dailyClicks: fillDailyClicks(getDailyClicks(row.code, dailyCutoff(STATS_DAYS)), STATS_DAYS),
  });
});

// QR codes are public, like the short links they encode.
// Scanning one is just a visit, so scans are counted as clicks automatically.
app.get('/api/qr/:code', async (req, res) => {
  const { code } = req.params;
  const row = CODE_PATTERN.test(code) ? findByCode(code) : null;
  if (!row) return res.status(404).json({ error: 'Link not found.' });

  try {
    const svg = await QRCode.toString(shortUrlFor(code), {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#4a0f1c', light: '#fcf5f3' },
    });
    res.set('Content-Type', 'image/svg+xml');
    res.set('Cache-Control', 'public, max-age=86400');
    if (req.query.download) {
      res.set('Content-Disposition', `attachment; filename="${code}-qr.svg"`);
    }
    return res.send(svg);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not create the QR code.' });
  }
});

// ---- Pages and redirect ----------------------------------------------------
app.get('/stats/:code', (req, res) => res.sendFile(page('stats.html')));

app.get('/:code', (req, res) => {
  const { code } = req.params;
  const row = CODE_PATTERN.test(code) ? lookupForRedirect(code) : null;

  if (!row) return res.status(404).sendFile(page('404.html'));

  // 410 Gone: the link existed but is no longer valid.
  if (isExpired(row.expires_at)) return res.status(410).sendFile(page('expired.html'));

  // Count the visit, but never let a stats failure break the redirect.
  // HEAD requests are skipped because they are usually checkers, not people.
  if (req.method !== 'HEAD') {
    try {
      recordClick(code, req.get('referer'), req.get('user-agent'));
    } catch (err) {
      console.error('Could not record click:', err);
    }
  }

  // 302 (temporary) so browsers do not cache the redirect and every visit is counted.
  return res.redirect(302, row.long_url);
});

// Anything else (unknown paths, bad API routes)
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  return res.status(404).sendFile(page('404.html'));
});

// Bad JSON, oversized bodies, and anything unexpected
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request is too large.' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong. Try again.' });
});

// Remove expired login sessions now and then hourly.
purgeExpiredSessions();
setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref();

app.listen(PORT, () => {
  console.log(`URL shortener running at ${BASE_URL}`);
});

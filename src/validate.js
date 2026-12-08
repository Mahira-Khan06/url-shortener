const MAX_URL_LENGTH = 2048;

/**
 * Checks and cleans a URL typed by a user.
 * Returns { ok: true, url } with a normalised URL, or { ok: false, error }.
 *
 * @param {unknown} input   what the user sent
 * @param {string}  ownHost host (with port) of this app, e.g. "localhost:3000"
 */
function validateUrl(input, ownHost) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, error: 'Enter a URL to shorten.' };
  }

  const raw = input.trim();
  if (raw.length > MAX_URL_LENGTH) {
    return { ok: false, error: `That URL is too long. The limit is ${MAX_URL_LENGTH} characters.` };
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw);
  const candidate = hasScheme ? raw : `https://${raw}`;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'That does not look like a valid URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http and https links can be shortened.' };
  }

  if (parsed.host.toLowerCase() === ownHost.toLowerCase()) {
    return { ok: false, error: 'This link already points to this site, so it cannot be shortened.' };
  }

  if (!parsed.hostname.includes('.')) {
    return { ok: false, error: 'That URL needs a domain, like example.com.' };
  }

  return { ok: true, url: parsed.href };
}

module.exports = { validateUrl, MAX_URL_LENGTH };

const ALIAS_MIN = 3;
const ALIAS_MAX = 30;
const ALIAS_PATTERN = /^[A-Za-z0-9_-]+$/;

const RESERVED_ALIASES = new Set([
  'api', 'health', 'stats', 'admin', 'static', 'assets', 'index',
  'login', 'logout', 'signup', 'register', 'account', 'dashboard', 'qr',
  'favicon', 'robots', 'expired', '404',
]);

/**
 * Returns { ok: true, alias } (alias is null when none was given)
 * or { ok: false, error }.
 */
function validateAlias(input) {
  if (input === undefined || input === null || input === '') {
    return { ok: true, alias: null };
  }
  if (typeof input !== 'string') {
    return { ok: false, error: 'The alias must be text.' };
  }

  const alias = input.trim();
  if (alias === '') return { ok: true, alias: null };

  if (alias.length < ALIAS_MIN || alias.length > ALIAS_MAX) {
    return { ok: false, error: `The alias must be ${ALIAS_MIN}-${ALIAS_MAX} characters long.` };
  }
  if (!ALIAS_PATTERN.test(alias)) {
    return { ok: false, error: 'The alias can only use letters, numbers, hyphens and underscores.' };
  }
  if (RESERVED_ALIASES.has(alias.toLowerCase())) {
    return { ok: false, error: 'That alias is reserved. Choose another one.' };
  }
  return { ok: true, alias };
}

const MAX_EXPIRY_HOURS = 24 * 365; // one year

/**
 * Turns "expires in N hours" into an ISO timestamp.
 * Returns { ok: true, expiresAt } (null means never) or { ok: false, error }.
 */
function validateExpiry(hours, now = new Date()) {
  if (hours === undefined || hours === null || hours === '') {
    return { ok: true, expiresAt: null };
  }

  const n = Number(hours);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_EXPIRY_HOURS) {
    return { ok: false, error: 'Choose an expiry between 1 hour and 1 year.' };
  }

  return { ok: true, expiresAt: new Date(now.getTime() + n * 3600 * 1000).toISOString() };
}

function isExpired(expiresAt, now = new Date()) {
  return Boolean(expiresAt) && new Date(expiresAt) <= now;
}

module.exports.validateAlias = validateAlias;
module.exports.validateExpiry = validateExpiry;
module.exports.isExpired = isExpired;
module.exports.RESERVED_ALIASES = RESERVED_ALIASES;

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,30}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

function validateUsername(input) {
  if (typeof input !== 'string' || !USERNAME_PATTERN.test(input.trim())) {
    return { ok: false, error: 'The username must be 3-30 characters: letters, numbers or underscores.' };
  }
  return { ok: true, username: input.trim() };
}

function validatePassword(input) {
  if (typeof input !== 'string' || input.length < PASSWORD_MIN || input.length > PASSWORD_MAX) {
    return { ok: false, error: `The password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters long.` };
  }
  return { ok: true, password: input };
}

module.exports.validateUsername = validateUsername;
module.exports.validatePassword = validatePassword;

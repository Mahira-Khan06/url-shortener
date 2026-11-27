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

require('dotenv').config();

const express = require('express');
const path = require('path');

const { insertUrl, findByCode } = require('./src/db');
const { generateCode } = require('./src/code');
const { validateUrl } = require('./src/validate');

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const OWN_HOST = new URL(BASE_URL).host;

const MAX_ATTEMPTS = 5;
const CODE_PATTERN = /^[0-9A-Za-z]{4,16}$/;

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Insert-and-retry is safer than "check, then insert": the UNIQUE constraint
// in the database is the real collision check, even with simultaneous requests.
function createShortUrl(longUrl) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = generateCode();
    try {
      insertUrl(code, longUrl);
      return code;
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') continue; // collision, try a new code
      throw err;
    }
  }
  throw new Error('Could not generate a unique code');
}

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/shorten', (req, res) => {
  const result = validateUrl(req.body && req.body.url, OWN_HOST);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }

  try {
    const code = createShortUrl(result.url);
    return res.status(201).json({
      code,
      shortUrl: `${BASE_URL}/${code}`,
      longUrl: result.url,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
});

app.get('/:code', (req, res) => {
  const { code } = req.params;
  const row = CODE_PATTERN.test(code) ? findByCode(code) : null;

  if (!row) {
    return res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
  }

  // 302 (temporary) so browsers do not cache the redirect.
  // This keeps click counting reliable when you add analytics on day 4.
  return res.redirect(302, row.long_url);
});

// Anything else (unknown paths, bad API routes)
app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

app.listen(PORT, () => {
  console.log(`URL shortener running at ${BASE_URL}`);
});

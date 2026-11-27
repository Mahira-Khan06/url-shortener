<<<<<<< HEAD
# URL Shortener


**Stack:** Node.js, Express, SQLite (better-sqlite3), plain HTML/CSS/JS.

## Setup

Requires Node.js 18 or newer.

```bash
cd url-shortener
npm install
cp .env.example .env     # a ready .env is already included in the zip
npm run dev              # or: npm start
```

Open http://localhost:3000.

## API

### `POST /api/shorten`

Request:

```json
{ "url": "https://example.com/some/very/long/page" }
```

Response `201`:

```json
{
  "code": "aZ3kP9q",
  "shortUrl": "http://localhost:3000/aZ3kP9q",
  "longUrl": "https://example.com/some/very/long/page"
}
```

Errors return `400` with `{ "error": "..." }` (empty, malformed, non-http(s), too long, or points to this site).

### `GET /:code`

Redirects (302) to the original URL. Unknown codes show the 404 page.

### `GET /health`

Returns `{ "status": "ok" }`.

## Project structure

```
url-shortener/
├── server.js          Express app, routes
├── src/
│   ├── db.js          SQLite connection, table, queries
│   ├── code.js        base62 short code generator
│   └── validate.js    URL validation and normalisation
├── public/
│   ├── index.html     main page
│   ├── style.css      maroon theme
│   ├── app.js         form handling, copy button
│   └── 404.html       link not found page
├── data/              SQLite file is created here (git-ignored)
├── .env.example
└── package.json
```

## Design notes

- **Short codes:** 7 random base62 characters from `crypto.randomBytes` (62^7 is about 3.5 trillion combinations). Bytes of 248 or above are discarded so every character is equally likely.
- **Collisions:** the `code` column has a UNIQUE constraint. The app inserts and, if the database reports a duplicate, generates a new code (up to 5 tries). This is safe even when two requests arrive at the same moment, unlike a separate "check, then insert".
- **302, not 301:** browsers cache 301 redirects, which would hide repeat visits from click analytics later.
- **Validation:** only http/https, max 2048 characters, must have a domain, scheme is optional when pasting, and links to this app's own host are rejected to prevent redirect loops.
- **Index:** UNIQUE on `code` creates an index, so redirect lookups stay fast.

## Try it

```bash
curl -X POST http://localhost:3000/api/shorten \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/hello"}'

curl -i http://localhost:3000/<code-from-above>
```

## Roadmap

- Days 4-5: click analytics, custom alias, expiry, rate limiting
- Days 6-7: QR code, stats page, deployment
=======
# url-shortener
>>>>>>> 4183f8de44707bf20c08afa9a5b777d067eb10df

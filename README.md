# URL Shortener

A small URL shortener with QR codes, click stats, custom aliases, link expiry and user accounts.

**Stack:** Node.js, Express, SQLite (better-sqlite3), plain HTML/CSS/JS. No frontend framework.

## Features

- Shorten a URL to a 7-character base62 code (or choose your own alias)
- 302 redirect, with every visit counted (time, referrer, browser)
- Optional expiry (1 hour to 1 year). Expired links return 410 Gone
- Same URL, same code: repeat requests reuse the existing link
- QR code for every link (SVG, downloadable). Scans count as clicks
- Stats page per link: total clicks, last click, 14-day chart, top referrers
- Accounts: log in to see all your links and delete them
- Rate limiting, input validation, in-memory LRU cache for redirects

## Setup

Requires Node.js 18 or newer.

```bash
npm install
cp .env.example .env
npm run dev              # or: npm start
npm test                 # starts the server on a temporary database and checks the API
```

Open http://localhost:3000. A database from earlier versions is upgraded automatically on start.

Deploying: see [DEPLOY.md](DEPLOY.md). Read its first section before choosing a host, because SQLite needs a disk that survives restarts.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `BASE_URL` | `http://localhost:PORT` | Public address, used in short links and QR codes, and to block self-links |
| `RATE_LIMIT_MAX` | `30` | Links one IP can create per 15 minutes |
| `TRUST_PROXY` | unset | Set to `1` behind a proxy so the real visitor IP is used |
| `DATA_DIR` | `./data` | Folder for the SQLite database (point it at a persistent disk in production) |

## API

### Links

| Method and path | What it does |
|---|---|
| `POST /api/shorten` | Create a link. Body: `{ "url", "alias"?, "expiresInHours"? }`. Returns `201` (new) or `200` with `"existing": true` (reused) |
| `GET /:code` | 302 redirect and count the visit. `404` if unknown, `410` if expired |
| `GET /api/links` | Your links with click counts (login required) |
| `DELETE /api/links/:code` | Delete one of your links and its click history (login required) |
| `GET /api/stats/:code` | Totals, last click, `dailyClicks` (14 days), `topReferrers` |
| `GET /api/qr/:code` | QR code as SVG. Add `?download=1` to download it |
| `GET /stats/:code` | The stats page |
| `GET /health` | `{ "status": "ok" }` |

`POST /api/shorten` errors: `400` invalid input, `409` alias taken, `429` rate limit hit.

**Who can see stats:** a link made while logged in can only be viewed by its owner (others get 404). A link made while logged out has no owner, so its stats are public.

### Accounts

| Method and path | What it does |
|---|---|
| `POST /api/register` | `{ "username", "password" }`. Username 3-30 letters, numbers or `_`. Password 8-128 characters. Logs you in |
| `POST /api/login` | `{ "username", "password" }` |
| `POST /api/logout` | Ends the session |
| `GET /api/me` | `{ "user": { "username" } }` or `{ "user": null }` |

## Design notes

**Short codes.** 7 random base62 characters from `crypto.randomBytes` (62^7 is about 3.5 trillion), with modulo bias removed. `code` is UNIQUE; the app inserts and retries on a duplicate error (up to 5 times). That stays correct for simultaneous requests, unlike "check, then insert".

**Redirects.** 302 rather than 301, because browsers cache 301s and would hide repeat visits from the counter. HEAD requests are not counted. A failure while counting never blocks the redirect.

**Cache.** Redirect lookups go through a 1000-entry LRU cache with a 60-second limit per entry (a Map, where the first key is always the least recently used). It saves one database read per hot link. Expiry is checked on every request, even for cached entries, and deleting a link removes it from the cache immediately. The click counter is still a database write per visit; batching those writes would be the next step at higher traffic.

**Passwords and sessions.**
- Passwords are hashed with scrypt (built into Node) and a random salt per user.
- Login creates a random 256-bit token. It is sent as an `HttpOnly`, `SameSite=Lax` cookie (and `Secure` over https). Only a SHA-256 hash of it is stored, so a leaked database cannot be used to log in.
- A wrong username and a wrong password give the same error and take similar time.
- Failed logins are rate limited, as is account creation.
- There are no CSRF tokens. Protection comes from `SameSite=Lax` and from the API accepting only JSON, which cross-site forms cannot send and cross-site scripts cannot send without a CORS preflight that this server does not allow.

**Expiry.** Stored as a UTC timestamp. Expired links return 410 Gone, not 404, because the link did exist.

**Link reuse.** A request with no alias and no expiry returns the caller's existing auto-generated link for that URL. Logged-out visitors share the pool of logged-out links; each account reuses only its own.

**Migrations.** `db.js` adds any missing column on start, so databases from earlier versions upgrade without losing data.

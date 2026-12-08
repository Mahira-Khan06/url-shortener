# Deploying

## The one thing to know first

This app keeps everything (links, click history, accounts) in a single SQLite file.
That file has to live on a disk that **survives restarts**. Where that is possible depends on the host:

| Host | Keeps the SQLite file? |
|---|---|
| Render, free web service | **No.** Local files are wiped on every redeploy, restart and idle spin-down (after 15 idle minutes). |
| Render, paid web service + persistent disk | Yes, files under the disk's mount path survive. |
| Railway with a volume | Yes, files under the volume's mount path survive. Check their current pricing. |
| A small VPS (Hetzner, DigitalOcean and similar) | Yes, it is a normal disk. |

The app reads `DATA_DIR` to decide where to put `shortener.db`. Point it at the mount path of your disk or volume.

## Option A: Render, free (good for a demo)

Fastest way to get a live link for your README. Data resets whenever the service restarts or sleeps, and the first request after a sleep takes about a minute.

1. Push the project to GitHub.
2. In Render: **New > Blueprint**, choose your repo. It reads `render.yaml`.
   Or do it by hand: **New > Web Service**, then use:
   - Build command: `npm install`
   - Start command: `npm start`
   - Health check path: `/health`
3. Add environment variables: `NODE_VERSION=22` and `TRUST_PROXY=1`.
4. Deploy. `BASE_URL` is picked up from Render's `RENDER_EXTERNAL_URL` automatically. If you add a custom domain, set `BASE_URL` to it.

## Option B: Render, paid, with a persistent disk

Same as above, plus:

1. Change the instance type to a paid one.
2. Add a **Disk** with mount path `/var/data`.
3. Add the variable `DATA_DIR=/var/data`.

A disk can only be attached to one instance, so the app cannot be scaled to several instances on it. That is fine here, because the cache and rate limiter are also per instance.

## Option C: Railway

1. New project, deploy from your GitHub repo.
2. Add a **Volume** to the service and note its mount path (for example `/data`).
3. Variables: `DATA_DIR=/data`, `TRUST_PROXY=1`, `NODE_VERSION=22` (or set the Node version in the project settings).
4. Under **Networking**, generate a public domain, then set `BASE_URL` to `https://<that-domain>`.

## After deploying

- Open `/health`. It should return `{"status":"ok"}`.
- Create a link and scan its QR code with your phone. The QR encodes `BASE_URL`, so if it points at `localhost` the scan will not work. Fix `BASE_URL`.
- Register an account and check that you stay logged in. The session cookie is marked `Secure` automatically when `BASE_URL` starts with `https://`.
- Set `TRUST_PROXY=1`. Without it every visitor appears to come from the proxy's IP, so rate limiting would block everyone together.

## If you want free hosting that keeps data

Move `src/db.js` from SQLite to a hosted Postgres database. Only that file talks to the database, so the routes stay the same. The two things to change are the SQL dialect (`AUTOINCREMENT`, `datetime('now')`, `INSERT ... ?` placeholders) and the unique-violation error code.

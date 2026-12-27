# DB Client

A lightweight, self-hosted web client for PostgreSQL, MySQL, MariaDB, Oracle and Apache Doris, with
shared connections and per-user or per-group permissions.

## Run

Needs Node 24 or newer.

```sh
npm install
cp .env.example .env             # then set the superadmin email and password
npm run dev                      # development
npm run build && npm start       # production
```

Open http://localhost:3000 and log in as the superadmin from `.env`. Everyone else registers as a normal
user. The app applies `.env` at every start, so to change the superadmin password, edit it and restart.

All users together open at most 5 connections to one database server; extra requests wait their turn. Set
`DB_MAX_CONNECTIONS` in `.env` to change that.
Changing the email makes a new superadmin; the old account stays an admin until you untick it. If the
variables are not set, the first account to register becomes the admin.

Everything the app stores is in one SQLite file, `data/app.db` (change it with `APP_DB=/path/app.db`).
It contains database passwords in plain text, so protect the file and its backups. Serve the app over
HTTPS when it is reachable by others.

## Test

```sh
npm test                                   # unit tests
test/start-dbs.sh /tmp/dbs                 # throwaway Postgres and MySQL
LIVE_DB=1 npm test                         # plus live driver tests
SUPERADMIN_EMAIL= SUPERADMIN_PASSWORD= APP_DB=/tmp/e2e.db npx next start -p 3100  # then, in another terminal:
node test/e2e.mjs                          # browser walkthrough, uses installed Chrome
# right-click and multi-select walkthrough: same, with another empty APP_DB and -p 3102
node test/e2e-menus.mjs
test/start-dbs.sh /tmp/dbs stop
```

## Docs

- [Plan and status](docs/PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)

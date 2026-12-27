# Plan

A small, self-hosted database client: one Next.js process, one SQLite file for its own data.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Framework | Next.js App Router, TypeScript, Tailwind | Requested |
| App storage | `node:sqlite` (built into Node) at `data/app.db` | No native module, no extra server |
| Drivers | `pg`, `mysql2` (MySQL, MariaDB, Doris), `oracledb` thin mode | No Oracle client install needed |
| Login | scrypt password hash, random session token in an httpOnly cookie | Only *connection* passwords are stored in plain text, as requested |
| Superadmin | `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` in `.env`, applied at every start | Known admin from day one. Without them, the first person to register becomes admin |
| Cell values | Always `string \| null`, end to end | No precision or time zone loss on bigint, decimal, timestamp |
| Row counts | Exact for small tables, statistics estimate (`~`) for large ones | Counting every big table would be slow |
| Folders | Per user | A shared connection can sit in a different folder for each person |
| Client state | zustand (tabs, drafts) + SWR (server data) | Both tiny |

## Permissions on a shared connection

| Permission | Allows |
|---|---|
| Read (always on) | Browse, filter, run `SELECT` |
| Write | Insert and delete rows |
| Update | Change existing rows |
| Write + Update | Also DDL and any other statement in query tabs |

Only the owner can edit, share or delete a connection. People it is shared with never receive its
host, user or password. The owner's browser gets the saved password only when they show or copy it. Admins get no automatic access to other people's connections.

## Phases

- [x] 1. Scaffold, app database, auth
- [x] 2. Driver layer: Postgres, MySQL/MariaDB/Doris, Oracle
- [x] 3. API routes: auth, admin, connections, shares, tree, metadata, rows, edits, query
- [x] 4. Pages: login, register, admin, connection form
- [x] 5. Workspace: sidebar tree, nested tabs, table list
- [x] 6. Table view: paging, filters, staged edits, commit; schema view; query tab
- [x] 7. Tests: unit, live Postgres and MySQL, browser walkthrough
- [x] 8. Right-click menus, multi-select, typed confirmations
- [x] 9. Shared database connections with a fair queue
- [x] 10. Table list grouped by name prefix
- [x] 11. Descriptions on folders and connections
- [x] 12. Connection form: show password, copy credentials or connection string, hide a single schema in tabs
- [x] 13. Settings: themes and defaults that a schema can override
- [x] 14. Hideable sidebars; friendly table and column names (display only)
- [x] 15. Preview mode: clicking tables reuses one tab per schema

## Status

All phases are built. Tested live against PostgreSQL 18 and MySQL 8.4, plus a full browser walkthrough.

**Not yet tested against a real server:** Oracle, Doris, MariaDB. Oracle SQL generation has unit tests
only. MariaDB and Doris share the MySQL driver.

## Later

- [ ] Verify Oracle, Doris and MariaDB on real servers
- [ ] Encrypt stored connection passwords
- [ ] Limit repeated failed logins
- [ ] Let users change their own password
- [ ] Cancel a running query (today it stops after 2 minutes)
- [ ] Export results

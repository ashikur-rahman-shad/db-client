# Architecture

```
src/
  app/            routes: pages and /api handlers (thin: auth, validate, call server/)
  components/     atomic design, imports only go downwards
    atoms/        Button, Input, Badge ...            no app knowledge
    molecules/    Modal, Menu, CellEditor ...         atoms combined
    organisms/    ConnectionTree, DataGrid ...        fetch data, use stores
    templates/    WorkspaceTemplate, AuthTemplate ... page layout
  stores/         zustand: open tabs, query drafts, collapsed folders
  lib/            types and helpers shared by browser and server
  server/         server only
    db.ts         SQLite schema
    auth.ts       sessions, password hashing
    access.ts     effective permission of a user on a connection
    superadmin.ts creates or updates the superadmin from the environment at startup
    metadata.ts   cached table lists and table schemas
    sql.ts        statement splitting and classification
    repos/        SQLite queries
    drivers/      one class per database family behind `DbDriver`
```

## Request path

Browser -> `/api/...` -> `requireUser` -> `access.ts` -> metadata cache or driver -> database.

## Sharing database connections

Database servers allow a limited number of connections and other apps use them too, so the number this app
opens does not grow with its users. See `server/drivers/index.ts` and `gate.ts`.

- **One pool per login.** Saved connections with the same host, port, database, user and password share it.
- **One line per server.** At most `DB_MAX_CONNECTIONS` (default 5) are open to one host and port. Extra
  requests wait: the user with the fewest running requests goes first. Queries and counts leave one slot
  free for browsing, and one user runs at most two of them at once. Waiting ends after 30 seconds
  (60 for query tabs).
- **One connection per request.** `session()` holds it, and every step of the request uses it.
- **Identical reads share an answer** while the first one is running. A finished write ends that.
- **When the server is full** the app closes idle connections, lowers its own limit and tries again without
  losing its place. The limit recovers by one every 15 seconds.
- One idle connection per login stays open for 5 minutes, so active users keep their place on a full server.

The line lives in memory. Running several copies of the app multiplies the limit.

## Metadata cache

`metadata_cache` holds the table list per schema and the structure of each opened table. With the
connection's cache setting on, it is used until someone presses refresh, runs DDL in a query tab, or
edits the connection. With it off nothing is stored and every request goes to the database.

## Editing rows

Edits are staged in the browser, keyed by row identity, so they survive paging and filtering. Commit
sends them all in one request and one transaction.

Row identity is the primary key, else a unique index over NOT NULL columns, else the full set of
comparable original values. Every update and delete must hit exactly one row or the commit rolls back.

Doris has no transactions for this: edits apply one by one, and update/delete need a UNIQUE KEY table.

## Right-click menus, selection and confirmations

- `stores/overlay.ts` holds the one context menu and the one confirm dialog; `OverlayHost` draws them.
  Call `onContext(event, label, () => entries)` to add a menu and `askConfirm({...})` to ask.
- Text fields, and Shift + right-click, keep the browser's own menu.
- `lib/use-selection.ts` gives every list the same rules: Ctrl/Cmd-click toggles, Shift-click selects
  a range, Escape clears. A right-click inside the selection acts on all of it, outside on that item only.
- Actions that cannot be undone set a `phrase` the user must type: deleting connections or groups,
  truncating and dropping tables, dropping columns.
- In query tabs the server answers 409 for `DROP`, `TRUNCATE`, `ALTER ... DROP`, and `DELETE`/`UPDATE`
  without `WHERE`, until the request says `confirmed`. This protects against slips, not against attackers;
  permissions do that.
- Truncate and drop never cascade. Postgres runs the whole action in one transaction. Other databases go
  table by table and report which ones failed.

## Enforcing read-only

`server/sql.ts` classifies each statement. When the user lacks write or update, statements classed as
reads also run in a `READ ONLY` transaction, so the database itself refuses hidden writes. Doris has
no such transaction and relies on classification only. For hard guarantees, use a database account
with limited grants.

## Adding a database

1. Add the type to `lib/db-types.ts` (label, default port, fields).
2. Implement `DbDriver`, or extend `MySqlDriver` / `PostgresDriver`.
3. Register it in `server/drivers/index.ts`.

## App database (SQLite, `data/app.db`)

| Table | Holds |
|---|---|
| `users`, `sessions` | Accounts and logins |
| `groups`, `group_members` | User groups managed by admins |
| `connections` | Connection details, selected schemas, cache setting, owner |
| `connection_shares` | One row per user or group a connection is shared with, plus its permissions |
| `folders`, `placements` | Each user's nested sidebar folders, their descriptions, and the order of items in them |
| `metadata_cache` | Table lists with row counts, and table structures |

Settings (`stores/settings.ts`: theme, default grouping, rows per page) are kept the same way, in their own
entry because every page can change them. A schema stores only what was chosen for it; the rest comes from
the settings. Themes are colour sets in `globals.css`, applied by a small script before the first paint
(`lib/themes.ts`). To add one, add its colours and its name; `test/themes.test.ts` checks readability.

Open tabs, unsaved query text and table grouping (per connection and schema) stay in the browser's local
storage, separately per user.

Table grouping (`lib/table-groups.ts`) splits names at underscores. A prefix used by one table makes no
group, and a group that would hold only one subgroup is merged with it.

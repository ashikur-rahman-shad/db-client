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

Driver pools live in memory, keyed by connection id and version, and close after 10 idle minutes.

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
| `folders`, `placements` | Each user's nested sidebar folders and the order of items in them |
| `metadata_cache` | Table lists with row counts, and table structures |

Open tabs and unsaved query text stay in the browser's local storage, separately per user.

"use client";
import clsx from "clsx";
import { Plus, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { ApiError, api, fetcher, message, paths } from "@/lib/api";
import { editIds, rowId, setCell, toEdits, type Pending, type PendingMap } from "@/lib/edits";
import { copyText } from "@/lib/clipboard";
import { friendlyName } from "@/lib/friendly";
import { opsFor } from "@/lib/filters";
import { toCsv, toInserts, toJson } from "@/lib/sql-text";
import { uid } from "@/lib/uid";
import { useEscape } from "@/lib/use-selection";
import { askTableAction } from "@/lib/table-actions";
import { askConfirm, onContext } from "@/stores/overlay";
import type { Access, Cached, Cell, DbType, Filter, FilterOp, RowsPage, Sort, TableInfo, TableSchema, Values } from "@/lib/types";
import { useSettings } from "@/stores/settings";
import { schemaKey, useWorkspace } from "@/stores/workspace";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { isEditable } from "../molecules/DataRow";
import { Pager } from "../molecules/Pager";
import { SortPicker } from "../molecules/SortPicker";
import { DataGrid, type GridRow } from "./DataGrid";
import { SchemaView } from "./SchemaView";

const NONE: PendingMap = new Map();
const NO_COLUMNS: string[] = [];
const STILL = { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false };

export function TableView({ tabId, connectionId, schemaName, table, type, view, access }: { tabId: string; connectionId: number; schemaName: string; table: string; type: DbType; view: "data" | "schema"; access: Access }) {
  const { mutate: mutateAny } = useSWRConfig();
  const setDirty = useWorkspace((s) => s.setDirty);
  const setTabView = useWorkspace((s) => s.setView);
  const setView = (v: "data" | "schema") => setTabView(tabId, v);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(0);
  const key = schemaKey(connectionId, schemaName), setGrouping = useWorkspace((s) => s.setGrouping);
  const ownFriendly = useWorkspace((s) => s.grouping[key]?.friendlyColumns), defaultFriendly = useSettings((s) => s.friendlyColumns);
  const friendly = ownFriendly ?? defaultFriendly;
  const show = friendly ? friendlyName : (name: string) => name;
  const defaultSize = useSettings((s) => s.pageSize);
  /** Chosen for this table, else the default. */
  const [ownSize, setPageSize] = useState<number | null>(null);
  const pageSize = ownSize ?? defaultSize;
  useEffect(() => setPage(0), [defaultSize]);
  const [sort, setSort] = useState<Sort | null>(null);
  const [filterMap, setFilterMap] = useState<Record<string, Filter>>({});
  const [pending, setPending] = useState<PendingMap>(NONE);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; id: string | null } | null>(null);

  useEscape(selected.size > 0, () => setSelected(new Set()));

  const schemaUrl = paths.schema(connectionId, schemaName, table);
  const meta = useSWR<Cached<TableSchema>>(schemaUrl, fetcher, STILL);
  const schema = meta.data?.data;
  const filters = useMemo(() => Object.values(filterMap), [filterMap]);

  const rowsUrl = paths.rows(connectionId, table);
  const data = useSWR(schema ? [rowsUrl, schemaName, filters, sort, page, pageSize] : null,
    () => api<RowsPage>(rowsUrl, "POST", { schema: schemaName, filters, sort, page, pageSize }), { ...STILL, keepPreviousData: true });
  const count = useSWR(schema ? [rowsUrl, schemaName, filters, "count"] : null, async () => {
    const { total } = await api<{ total: number | null }>(rowsUrl, "POST", { schema: schemaName, filters, count: true });
    if (total !== null && !filters.length) {
      void mutateAny<Cached<TableInfo[]>>(paths.tables(connectionId, schemaName), (old) => old && {
        ...old, data: old.data.map((t) => (t.name === table ? { ...t, rows: total, estimated: false } : t)),
      }, { revalidate: false });
    }
    return total;
  }, STILL);

  useEffect(() => setDirty(tabId, pending.size > 0), [pending.size, setDirty, tabId]);
  useEffect(() => () => setDirty(tabId, false), [setDirty, tabId]);

  const columns = data.data?.columns;
  const rows = useMemo<GridRow[]>(() => {
    if (!schema || !data.data) return [];
    const seen = new Map<string, number>();
    const inserts = [...pending].filter(([, p]) => p.kind === "insert").map(([id]) => ({ id, row: null })).reverse();
    return [...inserts, ...data.data.rows.map((row) => {
      let copy = 0;
      if (!schema.rowKey.length) { const k = JSON.stringify(row); copy = seen.get(k) ?? 0; seen.set(k, copy + 1); }
      return { id: rowId(schema, data.data!.columns, row, copy), row };
    })];
  }, [schema, data.data, pending]);

  const onFilter = useCallback((column: string, f: Filter | null) => {
    setFilterMap(({ [column]: _old, ...rest }) => (f ? { ...rest, [column]: f } : rest));
    setPage(0); setSelected(new Set());
  }, []);
  const onSelect = (ids: string[], on: boolean) => setSelected((s) => { const n = new Set(s); for (const i of ids) if (on) n.add(i); else n.delete(i); return n; });
  const onCell = (id: string, column: string, value: Cell) => {
    const row = rows.find((r) => r.id === id)?.row ?? [];
    setPending((p) => setCell(p, id, row, columns ?? [], column, value));
  };
  const goTo = (p: number) => { setPage(p); setSelected(new Set()); };
  const sortBy = (s: Sort | null) => { setSort(s); goTo(0); };

  const canDelete = access.write && !!schema && !schema.editBlocked;
  const canInsert = access.write && schema?.kind === "table";
  const markDeleted = (ids: ReadonlySet<string>) => {
    const next = new Map<string, Pending>(pending);
    for (const { id, row } of rows) {
      if (!ids.has(id)) continue;
      const p = next.get(id);
      if (p?.kind === "insert") next.delete(id);
      else next.set(id, { kind: "delete", original: p?.original ?? row! });
    }
    setPending(next); setSelected(new Set());
  };
  const revert = (ids?: ReadonlySet<string>) => {
    setPending(ids ? new Map([...pending].filter(([id]) => !ids.has(id))) : NONE);
    setSelected(new Set()); setProblem(null);
  };

  const insertRows = (list: Values[]) => {
    const next = new Map<string, Pending>(pending);
    for (const values of list) next.set(`new:${uid()}`, { kind: "insert", values });
    setPending(next);
  };
  const hide = (names: string[]) => {
    // A filter you cannot see would be confusing.
    if (names.some((n) => filterMap[n])) { setFilterMap((m) => Object.fromEntries(Object.entries(m).filter(([n]) => !names.includes(n)))); goTo(0); }
    setHidden((h) => new Set([...h, ...names]));
  };

  function rowMenu(e: React.MouseEvent, id: string, column: string | null, edit: () => void) {
    if (!schema || !columns) return;
    onContext(e, "Row", () => {
      const ids = selected.has(id) ? selected : new Set([id]);
      if (!selected.has(id)) setSelected(ids);
      const n = ids.size, rowsWord = n === 1 ? "row" : `${n} rows`;
      const col = schema.columns.find((c) => c.name === column);
      const known = schema.columns.filter((c) => columns.includes(c.name));
      // Values as shown, with pending changes applied. Undefined means "database default".
      const now = (rid: string, name: string): Cell | undefined => {
        const p = pending.get(rid);
        if (p?.kind === "insert") return p.values[name];
        if (p?.kind === "update" && name in p.changes) return p.changes[name];
        return (p?.original ?? rows.find((r) => r.id === rid)?.row)?.[columns.indexOf(name)];
      };
      const chosen = rows.filter((r) => ids.has(r.id));
      const table2d = (cs = known) => chosen.map((r) => cs.map((c) => now(r.id, c.name) ?? null));
      const names = known.map((c) => c.name);
      const value = col && now(id, col.name);
      const filterBy = (exact: FilterOp, loose: FilterOp, nul: FilterOp) => {
        const ops = opsFor(col!.category), op = value === null ? nul : ops.includes(exact) ? exact : loose;
        onFilter(col!.name, { column: col!.name, op, value: value ?? "" });
      };
      const can = (rid: string) => { const k = pending.get(rid)?.kind; return k === "insert" ? access.write : k !== "delete" && access.update && !schema.editBlocked; };
      const editable = !!col && isEditable(col);
      const filterable = !!col && value !== undefined && (value === null || col.category !== "binary");
      return [
        editable && can(id) && { label: "Edit cell", hint: "Enter", onSelect: edit },
        editable && col.nullable && [...ids].some(can) && { label: n === 1 ? "Set to NULL" : `Set ${col.name} to NULL in ${rowsWord}`, onSelect: () =>
          setPending((p) => chosen.filter((r) => can(r.id)).reduce((m, r) => setCell(m, r.id, r.row ?? [], columns, col.name, null), p)) }, "-",
        !!col && { label: "Copy cell", onSelect: () => copyText(value ?? "") },
        { label: `Copy ${rowsWord} as CSV`, onSelect: () => copyText(toCsv(names, table2d())) }, { label: `Copy ${rowsWord} as JSON`, onSelect: () => copyText(toJson(names, table2d(), known)) },
        { label: `Copy ${rowsWord} as INSERT`, onSelect: () => copyText(toInserts(type, table, known, table2d())) }, "-",
        filterable && { label: "Filter by this value", onSelect: () => filterBy("eq", "contains", "isNull") }, filterable && { label: "Exclude this value", onSelect: () => filterBy("ne", "notContains", "notNull") }, "-",
        canInsert && { label: `Duplicate ${rowsWord}`, onSelect: () => insertRows(chosen.map((r) => Object.fromEntries(known.filter((c) => !c.auto && isEditable(c)).flatMap((c) => { const v = now(r.id, c.name); return v === undefined ? [] : [[c.name, v]]; })))) },
        { label: "Select all on this page", onSelect: () => setSelected(new Set(rows.map((r) => r.id))) }, "-",
        [...ids].some((i) => pending.has(i)) && { label: "Undo changes", onSelect: () => revert(ids) },
        canDelete && { label: `Delete ${rowsWord}`, danger: true, onSelect: () => markDeleted(ids) },
      ];
    });
  }

  async function refresh() {
    setProblem(null);
    if (view === "schema") {
      setBusy(true);
      try { await meta.mutate(await api<Cached<TableSchema>>(`${schemaUrl}&refresh=1`), { revalidate: false }); } catch (e) { setProblem({ text: message(e), id: null }); }
      setBusy(false);
    } else await Promise.all([data.mutate(), count.mutate()]).catch(() => {}); // shown through data.error
  }
  async function commit() {
    if (!columns) return;
    setBusy(true); setProblem(null);
    try {
      await api(paths.edits(connectionId, table), "POST", { schema: schemaName, edits: toEdits(pending, columns) });
      setPending(NONE); setSelected(new Set());
      await Promise.all([data.mutate(), count.mutate()]).catch(() => {});
    } catch (e) {
      const index = e instanceof ApiError && typeof e.extra.index === "number" ? e.extra.index : null;
      setProblem({ text: `Nothing was saved. ${message(e)}`, id: index === null ? null : editIds(pending)[index] ?? null });
    }
    setBusy(false);
  }

  if (!schema) return <div className="p-4">{meta.error ? <Notice>{message(meta.error)}</Notice> : <Spinner label="Reading table structure" />}</div>;

  const kinds = { update: 0, delete: 0, insert: 0 };
  for (const p of pending.values()) kinds[p.kind]++;
  const summary = [kinds.update && `${kinds.update} changed`, kinds.insert && `${kinds.insert} new`, kinds.delete && `${kinds.delete} deleted`].filter(Boolean).join(", ");
  // Staged edits remember column positions, so they must be settled first.
  const dropColumns = access.write && access.update && schema.kind === "table" && !pending.size
    ? (names: string[]) => askTableAction({ connectionId, schema: schemaName }, "dropColumns", [table], names) : undefined;
  const selectedPending = [...selected].some((id) => pending.has(id));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1">
        <div role="tablist" aria-label="Table view" className="mr-2 flex rounded border border-line p-0.5">
          {(["data", "schema"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={clsx("h-6 rounded-sm px-2.5 capitalize", view === v ? "bg-accent-soft font-medium" : "text-soft hover:text-ink")}>{v}</button>
          ))}
        </div>
        <IconButton label={view === "data" ? "Refresh rows" : "Refresh structure"} onClick={refresh} disabled={busy}><RefreshCw size={13} className={clsx((busy || data.isValidating) && "animate-spin")} /></IconButton>
        {view === "data" ? (
          <>
            {canInsert && <Button variant="ghost" onClick={() => insertRows([{}])}><Plus size={13} aria-hidden /> Add row</Button>}
            {canDelete && <Button variant="ghost" disabled={!selected.size} onClick={() => markDeleted(selected)}><Trash2 size={13} aria-hidden /> Delete{selected.size ? ` ${selected.size}` : ""}</Button>}
            {selectedPending && <Button variant="ghost" onClick={() => revert(selected)}><Undo2 size={13} aria-hidden /> Undo selected</Button>}
            {pending.size > 0 && (
              <span className="flex items-center gap-1.5 rounded bg-panel py-0.5 pl-2.5 pr-0.5">
                <span aria-live="polite">{summary}</span>
                <Button variant="ghost" disabled={busy} onClick={() => askConfirm({ title: "Discard changes?", body: `${summary} in ${table}. Nothing has been saved yet.`, action: "Discard", onConfirm: () => revert() })}>Discard</Button>
                <Button variant="primary" disabled={busy} onClick={commit}>{busy ? "Committing…" : "Commit"}</Button>
              </span>
            )}
            {hidden.size > 0 && <Button variant="ghost" onClick={() => setHidden(new Set())}>Show {hidden.size} hidden</Button>}
            {schema.editBlocked && (access.update || access.write) && <span className="text-xs text-soft">{schema.editBlocked}</span>}
            {!access.update && !access.write && <span className="text-xs text-soft">Read only</span>}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-soft" title="Show underscores in column names as spaces. The real names do not change."><input type="checkbox" checked={friendly} onChange={(e) => setGrouping(key, { friendlyColumns: e.target.checked })} /> Friendly names</label>
              <SortPicker show={show} columns={schema.columns.map((c) => c.name).filter((n) => !hidden.has(n) || n === sort?.column)} sort={sort} onSort={sortBy} />
              <Pager page={page} pageSize={pageSize} shown={data.data?.rows.length ?? 0} hasMore={data.data?.hasMore ?? false} total={count.error ? null : count.data}
              onPage={goTo} onPageSize={(n) => { setPageSize(n); goTo(0); }} />
            </div>
          </>
        ) : <span className="text-xs text-soft">Read {new Date(meta.data!.fetchedAt).toLocaleString()}</span>}
      </div>
      {(problem || data.error) && <Notice className="m-2">{problem?.text ?? message(data.error)}</Notice>}
      {/* Both stay mounted so filters keep their text. */}
      <div className={clsx("min-h-0 flex-1 flex-col", view === "data" ? "flex" : "hidden")}>
        <DataGrid schema={schema} dataColumns={columns ?? NO_COLUMNS} hidden={hidden} filters={filterMap} onHide={hide} onShowAll={() => setHidden(new Set())} onRowMenu={rowMenu} onDropColumns={dropColumns} rows={rows} pending={pending} selected={selected} failedId={problem?.id ?? null} sort={sort} access={access}
          show={show} loading={data.isLoading} onSort={sortBy} onFilter={onFilter} onSelect={onSelect} onCell={onCell} />
      </div>
      {view === "schema" && <div className="min-h-0 flex-1"><SchemaView schema={schema} onDropColumns={dropColumns} /></div>}
    </div>
  );
}

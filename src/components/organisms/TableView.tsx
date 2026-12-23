"use client";
import clsx from "clsx";
import { Plus, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { ApiError, api, fetcher, message, paths } from "@/lib/api";
import { editIds, rowId, setCell, toEdits, type Pending, type PendingMap } from "@/lib/edits";
import type { Access, Cached, Cell, Filter, RowsPage, Sort, TableInfo, TableSchema } from "@/lib/types";
import { useWorkspace } from "@/stores/workspace";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { Pager } from "../molecules/Pager";
import { DataGrid, type GridRow } from "./DataGrid";
import { SchemaView } from "./SchemaView";

const NONE: PendingMap = new Map();
const STILL = { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false };

export function TableView({ tabId, connectionId, schemaName, table, access }: { tabId: string; connectionId: number; schemaName: string; table: string; access: Access }) {
  const { mutate: mutateAny } = useSWRConfig();
  const setDirty = useWorkspace((s) => s.setDirty);
  const [view, setView] = useState<"data" | "schema">("data");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [sort, setSort] = useState<Sort | null>(null);
  const [filterMap, setFilterMap] = useState<Record<string, Filter>>({});
  const [pending, setPending] = useState<PendingMap>(NONE);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; id: string | null } | null>(null);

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

  const markDeleted = () => {
    const next = new Map<string, Pending>(pending);
    for (const { id, row } of rows) {
      if (!selected.has(id)) continue;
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
  const canDelete = access.write && !schema.editBlocked;
  const canInsert = access.write && schema.kind === "table";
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
            {canInsert && <Button variant="ghost" onClick={() => setPending(new Map(pending).set(`new:${crypto.randomUUID()}`, { kind: "insert", values: {} }))}><Plus size={13} aria-hidden /> Add row</Button>}
            {canDelete && <Button variant="ghost" disabled={!selected.size} onClick={markDeleted}><Trash2 size={13} aria-hidden /> Delete{selected.size ? ` ${selected.size}` : ""}</Button>}
            {selectedPending && <Button variant="ghost" onClick={() => revert(selected)}><Undo2 size={13} aria-hidden /> Undo selected</Button>}
            {pending.size > 0 && (
              <span className="flex items-center gap-1.5 rounded bg-panel py-0.5 pl-2.5 pr-0.5">
                <span aria-live="polite">{summary}</span>
                <Button variant="ghost" disabled={busy} onClick={() => confirm("Discard all uncommitted changes in this table?") && revert()}>Discard</Button>
                <Button variant="primary" disabled={busy} onClick={commit}>{busy ? "Committing…" : "Commit"}</Button>
              </span>
            )}
            {schema.editBlocked && (access.update || access.write) && <span className="text-xs text-soft">{schema.editBlocked}</span>}
            {!access.update && !access.write && <span className="text-xs text-soft">Read only</span>}
            <div className="ml-auto"><Pager page={page} pageSize={pageSize} shown={data.data?.rows.length ?? 0} hasMore={data.data?.hasMore ?? false} total={count.error ? null : count.data}
              onPage={goTo} onPageSize={(n) => { setPageSize(n); goTo(0); }} /></div>
          </>
        ) : <span className="text-xs text-soft">Read {new Date(meta.data!.fetchedAt).toLocaleString()}</span>}
      </div>
      {(problem || data.error) && <Notice className="m-2">{problem?.text ?? message(data.error)}</Notice>}
      {/* Both stay mounted so filters keep their text. */}
      <div className={clsx("min-h-0 flex-1 flex-col", view === "data" ? "flex" : "hidden")}>
        <DataGrid schema={schema} rows={rows} pending={pending} selected={selected} failedId={problem?.id ?? null} sort={sort} access={access}
          loading={data.isLoading} onSort={(s) => { setSort(s); goTo(0); }} onFilter={onFilter} onSelect={onSelect} onCell={onCell} />
      </div>
      {view === "schema" && <div className="min-h-0 flex-1"><SchemaView schema={schema} /></div>}
    </div>
  );
}

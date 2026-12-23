"use client";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PendingMap } from "@/lib/edits";
import type { Access, Cell, Filter, Sort, TableSchema } from "@/lib/types";
import { ColumnFilter } from "../molecules/ColumnFilter";
import { DataRow, type RowActions } from "../molecules/DataRow";

export interface GridRow { id: string; row: Cell[] | null }
interface Props {
  schema: TableSchema;
  rows: GridRow[];
  pending: PendingMap;
  selected: ReadonlySet<string>;
  failedId: string | null;
  sort: Sort | null;
  access: Access;
  loading: boolean;
  onSort: (s: Sort | null) => void;
  onFilter: (column: string, f: Filter | null) => void;
  onSelect: (ids: string[], on: boolean) => void;
  onCell: (id: string, column: string, value: Cell) => void;
}

export function DataGrid({ schema, rows, pending, selected, failedId, sort, access, loading, onSort, onFilter, onSelect, onCell }: Props) {
  const [editing, setEditing] = useState<{ id: string; column: string } | null>(null);
  const last = useRef<string | null>(null);
  const latest = useRef({ rows, onSelect, onCell });
  latest.current = { rows, onSelect, onCell };

  const actions = useMemo<RowActions>(() => ({
    select: (id, on, range) => {
      const ids = latest.current.rows.map((r) => r.id);
      const a = ids.indexOf(last.current ?? ""), b = ids.indexOf(id);
      latest.current.onSelect(range && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id], on);
      last.current = id;
    },
    edit: (id, column) => setEditing({ id, column }),
    save: (id, column, value) => { setEditing(null); latest.current.onCell(id, column, value); },
    cancel: () => setEditing(null),
  }), []);
  const setFilter = useCallback((c: string) => (f: Filter | null) => onFilter(c, f), [onFilter]);
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="min-h-0 flex-1 overflow-auto" aria-busy={loading}>
      <table className="w-max border-separate border-spacing-0 font-mono text-xs">
        <thead className="sticky top-0 z-20 bg-panel font-sans">
          <tr>
            <th className="sticky left-0 z-10 w-8 border-b border-r border-line bg-panel"><input type="checkbox" aria-label="Select all rows on this page" checked={allOn} onChange={(e) => onSelect(rows.map((r) => r.id), e.target.checked)} /></th>
            {schema.columns.map((c) => {
              const dir = sort?.column === c.name ? sort.dir : null;
              return (
                <th key={c.name} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className="border-b border-r border-line px-1.5 py-1 text-left align-top">
                  <button type="button" title={`${c.name}: ${c.type}. Click to sort`} className="mb-1 flex w-full items-center gap-1.5"
                    onClick={() => onSort(dir === "asc" ? { column: c.name, dir: "desc" } : dir === "desc" ? null : { column: c.name, dir: "asc" })}>
                    <span className="font-semibold">{c.name}</span>
                    <span className="max-w-28 truncate font-normal text-faint">{c.type}</span>
                    {dir === "asc" ? <ArrowUp size={11} /> : dir === "desc" ? <ArrowDown size={11} /> : null}
                  </button>
                  <ColumnFilter column={c} onChange={setFilter(c.name)} />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={loading ? "opacity-60" : undefined}>
          {rows.map(({ id, row }) => {
            const p = pending.get(id);
            return <DataRow key={id} id={id} row={row} pending={p} columns={schema.columns} selected={selected.has(id)} failed={failedId === id}
              canEdit={p?.kind === "insert" ? access.write : access.update && !schema.editBlocked} editing={editing?.id === id ? editing.column : null} actions={actions} />;
          })}
        </tbody>
      </table>
      {!rows.length && !loading && <p className="p-6 text-soft">No rows match.</p>}
    </div>
  );
}

"use client";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PendingMap } from "@/lib/edits";
import { copyText } from "@/lib/clipboard";
import { useSelection } from "@/lib/use-selection";
import { onContext } from "@/stores/overlay";
import type { Access, Cell, Filter, Sort, TableSchema } from "@/lib/types";
import { ColumnFilter } from "../molecules/ColumnFilter";
import { DataRow, type RowActions } from "../molecules/DataRow";

export interface GridRow { id: string; row: Cell[] | null }
interface Props {
  schema: TableSchema;
  /** Column order of `rows`. */
  dataColumns: string[];
  hidden: ReadonlySet<string>;
  filters: Record<string, Filter>;
  onHide: (columns: string[]) => void;
  onShowAll: () => void;
  onRowMenu: (e: React.MouseEvent, id: string, column: string | null, edit: () => void) => void;
  /** Undefined when dropping is not possible right now. */
  onDropColumns?: (columns: string[]) => void;
  rows: GridRow[];
  pending: PendingMap;
  selected: ReadonlySet<string>;
  failedId: string | null;
  sort: Sort | null;
  access: Access;
  loading: boolean;
  /** How to display a column name. */
  show: (name: string) => string;
  onSort: (s: Sort | null) => void;
  onFilter: (column: string, f: Filter | null) => void;
  onSelect: (ids: string[], on: boolean) => void;
  onCell: (id: string, column: string, value: Cell) => void;
}

export function DataGrid({ schema, dataColumns, hidden, filters, onHide, onShowAll, onRowMenu, onDropColumns, rows, pending, selected, failedId, sort, access, loading, show, onSort, onFilter, onSelect, onCell }: Props) {
  const [editing, setEditing] = useState<{ id: string; column: string } | null>(null);
  const last = useRef<string | null>(null);
  const latest = useRef({ rows, onSelect, onCell, onRowMenu, selected });
  latest.current = { rows, onSelect, onCell, onRowMenu, selected };
  const columns = useMemo(() => schema.columns.filter((c) => !hidden.has(c.name)), [schema, hidden]);
  const at = useMemo(() => columns.map((c) => dataColumns.indexOf(c.name)), [columns, dataColumns]);
  const marks = useSelection(useMemo(() => columns.map((c) => c.name), [columns]));

  const actionsRef = useRef<RowActions>(null);
  const actions = useMemo<RowActions>(() => ({
    select: (id, on, range) => {
      const ids = latest.current.rows.map((r) => r.id);
      const a = ids.indexOf(last.current ?? ""), b = ids.indexOf(id);
      latest.current.onSelect(range && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id], on);
      last.current = id;
    },
    edit: (id, column) => setEditing({ id, column }),
    toggle: (id, range) => actionsRef.current!.select(id, range || !latest.current.selected.has(id), range),
    menu: (e, id, column) => { last.current = id; latest.current.onRowMenu(e, id, column, () => column && setEditing({ id, column })); },
    save: (id, column, value) => { setEditing(null); latest.current.onCell(id, column, value); },
    cancel: () => setEditing(null),
  }), []);
  actionsRef.current = actions;
  const setFilter = useCallback((c: string) => (f: Filter | null) => onFilter(c, f), [onFilter]);
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const columnMenu = (name: string) => {
    const names = marks.context(name), one = names.length === 1, many = `${names.length} columns`;
    const at = names.map((n) => dataColumns.indexOf(n));
    return [
      one && { label: "Sort ascending", onSelect: () => onSort({ column: name, dir: "asc" }) }, one && { label: "Sort descending", onSelect: () => onSort({ column: name, dir: "desc" }) },
      !!sort && { label: "Clear sort", onSelect: () => onSort(null) }, "-" as const,
      { label: one ? "Copy name" : "Copy names", onSelect: () => copyText(names.join("\n")) },
      { label: one ? "Copy values on this page" : `Copy ${many} on this page`, onSelect: () => copyText(rows.flatMap((r) => (r.row ? [at.map((i) => r.row![i] ?? "").join("\t")] : [])).join("\n")) }, "-" as const,
      names.some((n) => filters[n]) && { label: "Clear filter", onSelect: () => names.forEach((n) => onFilter(n, null)) },
      { label: one ? "Hide column" : `Hide ${many}`, disabled: names.length >= columns.length, onSelect: () => { onHide(names); marks.clear(); } },
      hidden.size > 0 && { label: "Show hidden columns", onSelect: onShowAll }, { label: "Select all columns", onSelect: marks.all }, "-" as const,
      !!onDropColumns && { label: one ? "Drop column…" : `Drop ${many}…`, danger: true, disabled: names.length >= schema.columns.length, onSelect: () => onDropColumns(names) },
    ];
  };
  return (
    <div className="min-h-0 flex-1 overflow-auto" aria-busy={loading}>
      <table className="w-max border-separate border-spacing-0 font-mono text-xs">
        <thead className="sticky top-0 z-20 bg-panel font-sans">
          <tr>
            <th className="sticky left-0 z-10 w-8 border-b border-r border-line bg-panel"><input type="checkbox" aria-label="Select all rows on this page" checked={allOn} onChange={(e) => onSelect(rows.map((r) => r.id), e.target.checked)} /></th>
            {columns.map((c) => {
              const dir = sort?.column === c.name ? sort.dir : null;
              return (
                <th key={c.name} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} data-column={c.name} aria-selected={marks.selected.has(c.name)} onContextMenu={(e) => onContext(e, `Column ${c.name}`, () => columnMenu(c.name))}
                  className={`border-b border-r border-line px-1.5 py-1 text-left align-top ${marks.selected.has(c.name) ? "bg-accent-soft" : ""}`}>
                  <button type="button" title={`${c.name}: ${c.type}. Click to sort, Ctrl/Cmd-click to select`} className="mb-1 flex w-full items-center gap-1.5"
                    onClick={(e) => !marks.click(c.name, e) && onSort(dir === "asc" ? { column: c.name, dir: "desc" } : dir === "desc" ? null : { column: c.name, dir: "asc" })}>
                    <span className="font-semibold">{show(c.name)}</span>
                    <span className="max-w-28 truncate font-normal text-faint">{c.type}</span>
                    {dir === "asc" ? <ArrowUp size={11} /> : dir === "desc" ? <ArrowDown size={11} /> : null}
                  </button>
                  <ColumnFilter column={c} filter={filters[c.name]} onChange={setFilter(c.name)} />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={loading ? "opacity-60" : undefined}>
          {rows.map(({ id, row }) => {
            const p = pending.get(id);
            return <DataRow key={id} id={id} row={row} pending={p} columns={columns} at={at} marked={marks.selected} selected={selected.has(id)} failed={failedId === id}
              canEdit={p?.kind === "insert" ? access.write : access.update && !schema.editBlocked} editing={editing?.id === id ? editing.column : null} actions={actions} />;
          })}
        </tbody>
      </table>
      {!rows.length && !loading && <p className="p-6 text-soft">No rows match.</p>}
    </div>
  );
}

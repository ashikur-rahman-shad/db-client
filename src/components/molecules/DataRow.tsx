"use client";
import clsx from "clsx";
import { memo } from "react";
import type { Pending } from "@/lib/edits";
import type { Cell, Column } from "@/lib/types";
import { CellText } from "../atoms/CellText";
import { CellEditor } from "./CellEditor";

export interface RowActions {
  select: (id: string, on: boolean, range: boolean) => void;
  edit: (id: string, column: string) => void;
  toggle: (id: string, range: boolean) => void;
  menu: (e: React.MouseEvent, id: string, column: string | null) => void;
  save: (id: string, column: string, value: Cell) => void;
  cancel: () => void;
}
interface Props {
  id: string;
  row: Cell[] | null;
  pending: Pending | undefined;
  columns: Column[];
  /** Position of each column in `row`. */
  at: number[];
  marked: ReadonlySet<string>;
  canEdit: boolean;
  selected: boolean;
  failed: boolean;
  editing: string | null;
  actions: RowActions;
}
const cell = "h-7 max-w-80 truncate border-b border-r border-line px-2 py-0.5";
export const isEditable = (c: Column) => !c.generated && c.category !== "binary";

/** One table row. A changed row is shown twice: yellow with the old values, green below with the new ones. */
export const DataRow = memo(function DataRow({ id, row, pending, columns, at, marked, canEdit, selected, failed, editing, actions }: Props) {
  const changed = pending?.kind === "update" ? pending.changes : null;
  const inserted = pending?.kind === "insert" ? pending.values : null;
  const deleted = pending?.kind === "delete";
  const values = pending && pending.kind !== "insert" ? pending.original : row;
  const editable = canEdit && !deleted;

  const line = (kind: "old" | "new", get: (c: Column, i: number) => Cell | undefined, tone: string) => (
    <tr data-row={id} data-state={kind === "new" ? "new" : deleted ? "deleted" : changed ? "old" : "clean"} onContextMenu={(e) => actions.menu(e, id, (e.target as HTMLElement).closest("td")?.dataset.column ?? null)}
      onMouseDown={(e) => { if (e.shiftKey && !(e.target as HTMLElement).closest("input, textarea")) e.preventDefault(); }}
      onClick={(e) => { if ((e.shiftKey || e.metaKey || e.ctrlKey) && !(e.target as HTMLElement).closest("input, select, textarea, button")) actions.toggle(id, e.shiftKey); }}
      className={clsx(tone, selected && !tone && "bg-accent-soft", failed && "outline-2 -outline-offset-2 outline-danger")}>
      <td className={clsx("sticky left-0 w-8 border-b border-r border-line text-center", tone || (selected ? "bg-accent-soft" : "bg-bg"))}>
        {(kind === "old" || inserted) && <input type="checkbox" aria-label="Select row" checked={selected} readOnly onClick={(e) => actions.select(id, e.currentTarget.checked, e.shiftKey)} />}
        {kind === "new" && changed && <span aria-label="New values" className="text-soft">→</span>}
      </td>
      {columns.map((c, i) => {
        const v = get(c, i);
        const canType = editable && isEditable(c);
        const active = editing === c.name && (kind === "new" || !changed);
        const touched = kind === "new" && (changed ? c.name in changed : c.name in inserted!);
        return (
          <td key={c.name} data-column={c.name} tabIndex={canType && !active ? 0 : undefined} title={!active && v && v.length > 30 ? v.slice(0, 1000) : undefined}
            onDoubleClick={canType ? () => actions.edit(id, c.name) : undefined}
            onKeyDown={canType && !active ? (e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); actions.edit(id, c.name); } } : undefined}
            className={clsx(cell, !tone && marked.has(c.name) && "bg-accent-soft", c.category === "number" && "text-right tabular-nums", touched && changed && "bg-new-strong font-semibold", active && "!overflow-visible !p-0.5")}>
            {active ? <CellEditor column={c} value={v} onSave={(x) => actions.save(id, c.name, x)} onCancel={actions.cancel} /> : <CellText value={v} />}
          </td>
        );
      })}
    </tr>
  );
  return (
    <>
      {values && line("old", (_c, i) => values[at[i]], deleted ? "bg-gone line-through decoration-danger/50" : changed ? "bg-old" : "")}
      {changed && line("new", (c, i) => (c.name in changed ? changed[c.name] : values![at[i]]), "bg-new")}
      {inserted && line("new", (c) => (c.name in inserted ? inserted[c.name] : undefined), "bg-new")}
    </>
  );
});

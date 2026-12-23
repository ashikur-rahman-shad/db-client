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
  save: (id: string, column: string, value: Cell) => void;
  cancel: () => void;
}
interface Props {
  id: string;
  row: Cell[] | null;
  pending: Pending | undefined;
  columns: Column[];
  canEdit: boolean;
  selected: boolean;
  failed: boolean;
  editing: string | null;
  actions: RowActions;
}
const cell = "h-7 max-w-80 truncate border-b border-r border-line px-2 py-0.5";
export const isEditable = (c: Column) => !c.generated && c.category !== "binary";

/** One table row. A changed row is shown twice: yellow with the old values, green below with the new ones. */
export const DataRow = memo(function DataRow({ id, row, pending, columns, canEdit, selected, failed, editing, actions }: Props) {
  const changed = pending?.kind === "update" ? pending.changes : null;
  const inserted = pending?.kind === "insert" ? pending.values : null;
  const deleted = pending?.kind === "delete";
  const values = pending && pending.kind !== "insert" ? pending.original : row;
  const editable = canEdit && !deleted;

  const line = (kind: "old" | "new", get: (c: Column, i: number) => Cell | undefined, tone: string) => (
    <tr data-row={id} data-state={kind === "new" ? "new" : deleted ? "deleted" : changed ? "old" : "clean"} className={clsx(tone, selected && !tone && "bg-accent-soft", failed && "outline-2 -outline-offset-2 outline-danger")}>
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
          <td key={c.name} tabIndex={canType && !active ? 0 : undefined} title={!active && v && v.length > 30 ? v.slice(0, 1000) : undefined}
            onDoubleClick={canType ? () => actions.edit(id, c.name) : undefined}
            onKeyDown={canType && !active ? (e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); actions.edit(id, c.name); } } : undefined}
            className={clsx(cell, c.category === "number" && "text-right tabular-nums", touched && changed && "bg-new-strong font-semibold", active && "!overflow-visible !p-0.5")}>
            {active ? <CellEditor column={c} value={v} onSave={(x) => actions.save(id, c.name, x)} onCancel={actions.cancel} /> : <CellText value={v} />}
          </td>
        );
      })}
    </tr>
  );
  return (
    <>
      {values && line("old", (_c, i) => values[i], deleted ? "bg-gone line-through decoration-danger/50" : changed ? "bg-old" : "")}
      {changed && line("new", (c, i) => (c.name in changed ? changed[c.name] : values![i]), "bg-new")}
      {inserted && line("new", (c) => (c.name in inserted ? inserted[c.name] : undefined), "bg-new")}
    </>
  );
});

"use client";
import { useState } from "react";
import type { Cell, Column } from "@/lib/types";

/** The right input for the column type. Enter or leaving saves, Escape cancels. */
export function CellEditor({ column, value, onSave, onCancel }: {
  column: Column; value: Cell | undefined; onSave: (v: Cell) => void; onCancel: () => void;
}) {
  const start = value ?? "";
  const [text, setText] = useState(start);
  const cls = "w-full min-w-32 rounded border-2 border-accent bg-bg px-1.5 py-0.5 font-mono text-xs text-ink outline-none";
  const done = (v: string) => (v === start && value != null ? onCancel() : value == null && v === "" && column.category !== "text" ? onCancel() : onSave(v));
  // Leaving an untouched NULL text cell must not turn it into an empty string.
  const leave = () => (text === start ? onCancel() : done(text));
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
    if (e.key === "Enter" && !(multiline && e.shiftKey)) { e.preventDefault(); leave(); }
  };
  const multiline = column.category === "json" || /text|clob/i.test(column.type) || start.length > 80 || start.includes("\n");

  const options = column.enumValues ?? (column.category === "boolean" ? (start === "1" || start === "0" ? ["1", "0"] : ["true", "false"]) : null);
  if (options) {
    const all = value != null && !options.includes(value) ? [value, ...options] : options;
    return (
      <select autoFocus aria-label={column.name} className={cls} value={value ?? "\0"} onKeyDown={keys} onBlur={onCancel}
        onChange={(e) => onSave(e.target.value === "\0" ? null : e.target.value)}>
        {value == null && !column.nullable && <option value={"\0"} disabled>Choose…</option>}
        {column.nullable && <option value={"\0"}>NULL</option>}
        {all.map((o) => <option key={o} value={o}>{o === "" ? "(empty)" : o}</option>)}
      </select>
    );
  }

  // The browser date-time picker cannot hold a time zone or microseconds, so those stay as text.
  const plainDateTime = column.category === "datetime" && !/zone|tz/i.test(column.type) && (start === "" || /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?(\.0+)?$/.test(start));
  const type = column.category === "date" && (start === "" || /^\d{4}-\d\d-\d\d$/.test(start)) ? "date" : plainDateTime ? "datetime-local" : "text";
  const shown = type === "datetime-local" ? text.replace(" ", "T").replace(/\.0+$/, "") : text;
  return (
    <div className="flex items-start gap-1" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && leave()}>
      {multiline
        ? <textarea autoFocus aria-label={column.name} rows={Math.min(8, start.split("\n").length + 2)} className={`${cls} min-w-72 resize`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} />
        : <input autoFocus aria-label={column.name} type={type} step={type === "datetime-local" ? 1 : undefined} inputMode={column.category === "number" ? "decimal" : undefined}
            className={cls} value={shown} onKeyDown={keys} onFocus={(e) => e.target.select()}
            onChange={(e) => setText(type === "datetime-local" ? e.target.value.replace("T", " ") : e.target.value)} />}
      {column.nullable && <button type="button" onClick={() => onSave(null)} className="h-6 shrink-0 rounded border border-line bg-raised px-1.5 text-[11px] text-ink hover:bg-hover">NULL</button>}
    </div>
  );
}

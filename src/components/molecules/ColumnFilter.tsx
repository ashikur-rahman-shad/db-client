"use client";
import { useEffect, useRef, useState } from "react";
import { OP_LABELS, needsValue, opsFor } from "@/lib/filters";
import type { Column, Filter, FilterOp } from "@/lib/types";

export function ColumnFilter({ column, onChange }: { column: Column; onChange: (f: Filter | null) => void }) {
  const ops = opsFor(column.category);
  const [op, setOp] = useState<FilterOp>(ops[0]);
  const [value, setValue] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const send = (o: FilterOp, v: string, wait = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(!needsValue(o) || v !== "" ? { column: column.name, op: o, value: needsValue(o) ? v : "" } : null), wait);
  };
  const cls = "h-6 min-w-0 rounded border border-line bg-bg px-1 text-xs font-normal text-ink";
  const pick = column.enumValues && (op === "eq" || op === "ne");
  return (
    <div className="flex gap-1">
      <select aria-label={`${column.name} filter type`} title={OP_LABELS[op]} className={`${cls} w-20 text-soft`} value={op}
        onChange={(e) => { const o = e.target.value as FilterOp; setOp(o); send(o, value); }}>
        {ops.map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
      </select>
      {needsValue(op) && (pick
        ? <select aria-label={`Filter ${column.name}`} className={`${cls} w-24`} value={value} onChange={(e) => { setValue(e.target.value); send(op, e.target.value); }}>
            <option value="">Any</option>{column.enumValues!.map((v) => <option key={v}>{v}</option>)}
          </select>
        : <input aria-label={`Filter ${column.name}`} placeholder="Filter" className={`${cls} w-24 flex-1`} value={value}
            onChange={(e) => { setValue(e.target.value); send(op, e.target.value, 450); }}
            onKeyDown={(e) => { if (e.key === "Enter") send(op, value); if (e.key === "Escape") { setValue(""); send(op, ""); } }} />)}
    </div>
  );
}

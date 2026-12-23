"use client";
import { useMemo } from "react";
import { copyText } from "@/lib/clipboard";
import { toCsv, toJson } from "@/lib/sql-text";
import type { QueryResult } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { onContext } from "@/stores/overlay";
import { CellText } from "../atoms/CellText";

export function ResultTable({ result }: { result: QueryResult }) {
  const rows = useSelection(useMemo(() => result.rows.map((_, i) => String(i)), [result]));
  const cols = useSelection(useMemo(() => result.columns.map((_, i) => String(i)), [result]));
  const rowMenu = (id: string, column: string | undefined) => {
    const ids = new Set(rows.context(id)), chosen = result.rows.filter((_, i) => ids.has(String(i))), word = chosen.length === 1 ? "row" : `${chosen.length} rows`;
    return [
      column !== undefined && { label: "Copy cell", onSelect: () => copyText(result.rows[Number(id)][Number(column)] ?? "") }, "-" as const,
      { label: `Copy ${word} as CSV`, onSelect: () => copyText(toCsv(result.columns, chosen)) }, { label: `Copy ${word} as JSON`, onSelect: () => copyText(toJson(result.columns, chosen)) }, "-" as const,
      { label: "Select all rows", onSelect: rows.all },
    ];
  };
  const colMenu = (id: string) => {
    const at = cols.context(id).map(Number), pick = (r: (string | null)[]) => at.map((i) => r[i]);
    return [{ label: at.length === 1 ? "Copy name" : "Copy names", onSelect: () => copyText(pick(result.columns).join("\n")) }, { label: at.length === 1 ? "Copy column" : `Copy ${at.length} columns`, onSelect: () => copyText(toCsv(pick(result.columns) as string[], result.rows.map(pick))) },
      { label: "Select all columns", onSelect: cols.all }];
  };
  return (
    <table className="w-max border-separate border-spacing-0 font-mono text-xs">
      <thead className="sticky top-0 bg-panel font-sans"><tr>
        <th className="border-b border-r border-line px-2 py-1 font-normal text-faint">#</th>
        {result.columns.map((c, i) => <th key={i} onClick={(e) => cols.click(String(i), e)} onContextMenu={(e) => onContext(e, `Column ${c}`, () => colMenu(String(i)))}
          className={`select-none border-b border-r border-line px-2 py-1 text-left font-semibold ${cols.selected.has(String(i)) ? "bg-accent-soft" : ""}`}>{c}</th>)}
      </tr></thead>
      <tbody>{result.rows.map((r, i) => (
        <tr key={i} aria-selected={rows.selected.has(String(i))} className={rows.selected.has(String(i)) ? "bg-accent-soft" : "hover:bg-hover"} onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
          onClick={(e) => { if (e.shiftKey || e.metaKey || e.ctrlKey) rows.click(String(i), e); }}
          onContextMenu={(e) => onContext(e, `Row ${i + 1}`, () => rowMenu(String(i), (e.target as HTMLElement).closest("td")?.dataset.column))}>
          <td className="border-b border-r border-line p-0 text-right"><button type="button" aria-label={`Select row ${i + 1}`} onClick={(e) => { e.stopPropagation(); if (!rows.click(String(i), e)) rows.toggle(String(i)); }} className="w-full px-2 text-right tabular-nums text-faint">{i + 1}</button></td>
          {r.map((v, j) => <td key={j} data-column={j} title={v && v.length > 30 ? v.slice(0, 1000) : undefined} className={`h-6 max-w-80 truncate border-b border-r border-line px-2 ${cols.selected.has(String(j)) ? "bg-accent-soft" : ""}`}><CellText value={v} /></td>)}
        </tr>
      ))}</tbody>
    </table>
  );
}

import { ArrowDown, ArrowUp } from "lucide-react";
import type { Sort } from "@/lib/types";
import { IconButton } from "../atoms/IconButton";

/** Column to sort by, and a button that flips the direction. */
export function SortPicker({ columns, show, sort, onSort }: { columns: string[]; /** How to display a name. */ show: (name: string) => string; sort: Sort | null; onSort: (s: Sort | null) => void }) {
  const up = sort?.dir === "asc";
  return (
    <div className="flex items-center gap-0.5 text-xs text-soft">
      {/* Values are prefixed so a column can never be mistaken for "no sort". */}
      <select aria-label="Sort by" title={sort ? `Sorted by ${sort.column}` : "Sort rows"} className="h-6 max-w-40 rounded border border-line bg-bg px-1" value={sort ? `c:${sort.column}` : ""}
        onChange={(e) => onSort(e.target.value ? { column: e.target.value.slice(2), dir: sort?.dir ?? "asc" } : null)}>
        <option value="">No sort</option>
        {columns.map((c) => <option key={c} value={`c:${c}`}>{show(c)}</option>)}
      </select>
      {sort && <IconButton label={up ? "Ascending. Switch to descending" : "Descending. Switch to ascending"} onClick={() => onSort({ ...sort, dir: up ? "desc" : "asc" })}>{up ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</IconButton>}
    </div>
  );
}

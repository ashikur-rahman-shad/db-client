import type { QueryResult } from "@/lib/types";
import { CellText } from "../atoms/CellText";

export function ResultTable({ result }: { result: QueryResult }) {
  return (
    <table className="w-max border-separate border-spacing-0 font-mono text-xs">
      <thead className="sticky top-0 bg-panel font-sans"><tr>
        <th className="border-b border-r border-line px-2 py-1 font-normal text-faint">#</th>
        {result.columns.map((c, i) => <th key={i} className="border-b border-r border-line px-2 py-1 text-left font-semibold">{c}</th>)}
      </tr></thead>
      <tbody>{result.rows.map((r, i) => (
        <tr key={i} className="hover:bg-hover">
          <td className="border-b border-r border-line px-2 text-right tabular-nums text-faint">{i + 1}</td>
          {r.map((v, j) => <td key={j} title={v && v.length > 30 ? v.slice(0, 1000) : undefined} className="h-6 max-w-80 truncate border-b border-r border-line px-2"><CellText value={v} /></td>)}
        </tr>
      ))}</tbody>
    </table>
  );
}

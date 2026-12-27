"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PAGE_SIZES } from "@/stores/settings";
import { IconButton } from "../atoms/IconButton";

export function Pager({ page, pageSize, shown, hasMore, total, onPage, onPageSize }: {
  page: number; pageSize: number; shown: number; hasMore: boolean; total: number | null | undefined;
  onPage: (p: number) => void; onPageSize: (n: number) => void;
}) {
  const from = page * pageSize + 1;
  const count = total === undefined ? "counting…" : total === null ? (hasMore ? "many" : String(from + shown - 1)) : total.toLocaleString("en-US");
  const pages = total == null ? null : Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pages" className="flex items-center gap-1.5 text-xs text-soft">
      <span className="tabular-nums">{shown ? `${from.toLocaleString("en-US")}–${(from + shown - 1).toLocaleString("en-US")}` : "0"} of {count}</span>
      <select aria-label="Rows per page" className="h-6 rounded border border-line bg-bg px-1" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
        {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} rows</option>)}
      </select>
      <IconButton label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)}><ChevronLeft size={14} /></IconButton>
      <span className="tabular-nums">Page {page + 1}{pages ? ` of ${pages.toLocaleString("en-US")}` : ""}</span>
      <IconButton label="Next page" disabled={!hasMore} onClick={() => onPage(page + 1)}><ChevronRight size={14} /></IconButton>
    </nav>
  );
}

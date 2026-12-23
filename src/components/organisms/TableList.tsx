"use client";
import clsx from "clsx";
import { Eye, RefreshCw, Table2 } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { api, fetcher, formatCount, message, paths } from "@/lib/api";
import type { Cached, TableInfo } from "@/lib/types";
import { useWorkspace } from "@/stores/workspace";
import { IconButton } from "../atoms/IconButton";
import { Input } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";

export function TableList({ connectionId, schema, activeTable, cacheEnabled }: { connectionId: number; schema: string; activeTable: string | null; cacheEnabled: boolean }) {
  const url = paths.tables(connectionId, schema);
  const { data, error, mutate, isValidating } = useSWR<Cached<TableInfo[]>>(url, fetcher, { revalidateOnFocus: false, dedupingInterval: 5000 });
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const openTable = useWorkspace((s) => s.openTable);
  const list = data?.data.filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()));

  const refresh = async () => {
    setBusy(true); setProblem("");
    try { await mutate(await api<Cached<TableInfo[]>>(`${url}&refresh=1`), { revalidate: false }); } catch (e) { setProblem(message(e)); }
    setBusy(false);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
        <h2 className="min-w-0 flex-1 truncate font-semibold">Tables{data && <span className="font-normal text-soft"> ({data.data.length})</span>}</h2>
        <IconButton label="Refresh tables and row counts" onClick={refresh} disabled={busy}><RefreshCw size={13} className={clsx((busy || isValidating) && "animate-spin")} /></IconButton>
      </div>
      <div className="px-2 pb-2"><Input type="search" className="h-7" aria-label="Search tables" placeholder="Search tables" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
      {(problem || (error && !data)) && <Notice className="mx-2 mb-2">{problem || message(error)}</Notice>}
      <div className="flex-1 overflow-y-auto px-1.5">
        {!data && !error ? <div className="p-2"><Spinner /></div> : list && !list.length ? <p className="p-2 text-soft">{filter ? "No tables match." : "This schema has no tables."}</p> : (
          <ul>{list?.map((t) => (
            <li key={t.name}><button type="button" onClick={() => openTable(connectionId, schema, t.name)} title={t.name}
              className={clsx("flex h-6 w-full items-center gap-1.5 rounded px-1.5 text-left", t.name === activeTable ? "bg-accent-soft font-medium" : "hover:bg-hover")}>
              {t.kind === "view" ? <Eye size={12} className="shrink-0 text-faint" aria-label="View" /> : <Table2 size={12} className="shrink-0 text-faint" aria-hidden />}
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-soft" title={t.estimated && t.rows !== null ? "Estimate from database statistics" : undefined}>{t.kind === "view" ? "" : formatCount(t.rows, t.estimated)}</span>
            </button></li>
          ))}</ul>
        )}
      </div>
      {data && <p className="shrink-0 border-t border-line px-3 py-1.5 text-xs text-soft">{cacheEnabled ? "Cached" : "Read"} {new Date(data.fetchedAt).toLocaleString()}</p>}
    </div>
  );
}

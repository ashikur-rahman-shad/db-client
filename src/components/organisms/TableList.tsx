"use client";
import clsx from "clsx";
import { Eye, RefreshCw, Table2 } from "lucide-react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { api, fetcher, formatCount, message, paths } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { selectSql } from "@/lib/sql-text";
import { askTableAction } from "@/lib/table-actions";
import type { Access, Cached, DbType, TableInfo } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { onContext, type MenuEntry } from "@/stores/overlay";
import { useWorkspace } from "@/stores/workspace";
import { IconButton } from "../atoms/IconButton";
import { Input } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { SelectionBar } from "../atoms/SelectionBar";
import { Spinner } from "../atoms/Spinner";

export function TableList({ connectionId, schema, activeTable, cacheEnabled, type, access }: { connectionId: number; schema: string; activeTable: string | null; cacheEnabled: boolean; type: DbType; access: Access }) {
  const url = paths.tables(connectionId, schema);
  const { data, error, mutate, isValidating } = useSWR<Cached<TableInfo[]>>(url, fetcher, { revalidateOnFocus: false, dedupingInterval: 5000 });
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const openTable = useWorkspace((s) => s.openTable), openQuery = useWorkspace((s) => s.openQuery);
  const list = useMemo(() => data?.data.filter((t) => t.name.toLowerCase().includes(filter.toLowerCase())), [data, filter]);
  const selection = useSelection(useMemo(() => list?.map((t) => t.name) ?? [], [list]));

  const refresh = async () => {
    setBusy(true); setProblem("");
    try { await mutate(await api<Cached<TableInfo[]>>(`${url}&refresh=1`), { revalidate: false }); } catch (e) { setProblem(message(e)); }
    setBusy(false);
  };
  const menu = (names: string[]): (MenuEntry | false)[] => {
    const one = names.length === 1 ? names[0] : null, many = `${names.length} tables`;
    const views = data!.data.some((t) => t.kind === "view" && names.includes(t.name));
    const full = access.write && access.update, ref = { connectionId, schema };
    return [
      { label: one ? "Open" : `Open ${many}`, disabled: names.length > 20, onSelect: () => names.forEach((n) => openTable(connectionId, schema, n)) },
      one !== null && { label: "View structure", onSelect: () => openTable(connectionId, schema, one, "schema") },
      { label: one ? "New query from table" : "New queries from tables", disabled: names.length > 20, onSelect: () => openQuery(connectionId, schema, names.map((n) => selectSql(type, n) + ";").join("\n\n")) }, "-",
      { label: one ? "Copy name" : "Copy names", onSelect: () => copyText(names.join("\n")) }, "-",
      full && !views && { label: one ? "Truncate…" : `Truncate ${many}…`, danger: true, onSelect: () => askTableAction(ref, "truncate", names) },
      full && { label: one ? "Drop…" : `Drop ${many}…`, danger: true, onSelect: () => askTableAction(ref, "drop", names) },
    ];
  };
  const blankMenu = (): MenuEntry[] => [{ label: "New query", onSelect: () => openQuery(connectionId, schema) }, { label: "Refresh", onSelect: refresh }, "-", { label: "Select all", onSelect: selection.all }];
  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => onContext(e, "Tables", blankMenu)}>
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
        <h2 className="min-w-0 flex-1 truncate font-semibold">Tables{data && <span className="font-normal text-soft"> ({data.data.length})</span>}</h2>
        <IconButton label="Refresh tables and row counts" onClick={refresh} disabled={busy}><RefreshCw size={13} className={clsx((busy || isValidating) && "animate-spin")} /></IconButton>
      </div>
      <div className="px-2 pb-2"><Input type="search" className="h-7" aria-label="Search tables" placeholder="Search tables" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
      {(problem || (error && !data)) && <Notice className="mx-2 mb-2">{problem || message(error)}</Notice>}
      <SelectionBar count={selection.selected.size} onClear={selection.clear} />
      <div className="flex-1 overflow-y-auto px-1.5 pb-6">
        {!data && !error ? <div className="p-2"><Spinner /></div> : list && !list.length ? <p className="p-2 text-soft">{filter ? "No tables match." : "This schema has no tables."}</p> : (
          <ul>{list?.map((t) => (
            <li key={t.name}><button type="button" title={t.name} aria-pressed={selection.selected.has(t.name)}
              onClick={(e) => { if (!selection.click(t.name, e)) openTable(connectionId, schema, t.name); }} onContextMenu={(e) => onContext(e, t.name, () => menu(selection.context(t.name)))}
              className={clsx("flex h-6 w-full items-center gap-1.5 rounded px-1.5 text-left", selection.selected.has(t.name) ? "bg-accent-soft outline-1 -outline-offset-1 outline-accent/60" : t.name === activeTable ? "bg-accent-soft font-medium" : "hover:bg-hover")}>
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

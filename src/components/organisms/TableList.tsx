"use client";
import clsx from "clsx";
import { ChevronDown, ChevronRight, Eye, RefreshCw, RotateCcw } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import { api, fetcher, formatCount, message, paths } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { friendlyName } from "@/lib/friendly";
import { selectSql } from "@/lib/sql-text";
import { askTableAction } from "@/lib/table-actions";
import { groupKeys, groupTables, isGroup, visibleTables, type TableGroup, type TableNode } from "@/lib/table-groups";
import type { Access, Cached, DbType, TableInfo } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { onContext, type MenuEntry } from "@/stores/overlay";
import { useSettings } from "@/stores/settings";
import { schemaKey, tableTabId, useWorkspace } from "@/stores/workspace";
import { IconButton } from "../atoms/IconButton";
import { Input } from "../atoms/Input";
import { LevelsInput } from "../atoms/LevelsInput";
import { Notice } from "../atoms/Notice";
import { SelectionBar } from "../atoms/SelectionBar";
import { Spinner } from "../atoms/Spinner";

const NONE_OPEN: string[] = [];

export function TableList({ connectionId, schema, activeTable, cacheEnabled, type, access }: { connectionId: number; schema: string; activeTable: string | null; cacheEnabled: boolean; type: DbType; access: Access }) {
  const url = paths.tables(connectionId, schema);
  const { data, error, mutate, isValidating } = useSWR<Cached<TableInfo[]>>(url, fetcher, { revalidateOnFocus: false, dedupingInterval: 5000 });
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const openTable = useWorkspace((s) => s.openTable), openQuery = useWorkspace((s) => s.openQuery), keepTab = useWorkspace((s) => s.keepTab);
  const key = schemaKey(connectionId, schema);
  const own = useWorkspace((s) => s.grouping[key]), defaults = useSettings();
  const grouping = { on: own?.on ?? defaults.groupByName, levels: own?.levels ?? defaults.groupLevels, open: own?.open ?? NONE_OPEN };
  const friendly = own?.friendlyTables ?? defaults.friendlyTables;
  const list = useMemo(() => {
    const text = filter.toLowerCase();
    return data?.data.filter((t) => t.name.toLowerCase().includes(text) || (friendly && friendlyName(t.name).toLowerCase().includes(text)));
  }, [data, filter, friendly]);
  const differs = friendly !== defaults.friendlyTables || grouping.on !== defaults.groupByName || (grouping.on && grouping.levels !== defaults.groupLevels);
  const show = friendly ? friendlyName : (name: string) => name;
  const setGrouping = useWorkspace((s) => s.setGrouping);
  const nodes = useMemo<TableNode[]>(() => (grouping.on ? groupTables(list ?? [], grouping.levels) : list ?? []), [list, grouping.on, grouping.levels]);
  // While searching, groups start open so matches show, and closing one is not remembered.
  const [shut, setShut] = useState<string[]>([]);
  const isOpen = useCallback((k: string) => (filter ? !shut.includes(k) : grouping.open.includes(k)), [filter, shut, grouping.open]);
  const selection = useSelection(useMemo(() => visibleTables(nodes, isOpen), [nodes, isOpen]));
  const setOpen = (keys: string[], open: boolean) => {
    const add = (l: string[]) => [...new Set([...l, ...keys])], drop = (l: string[]) => l.filter((k) => !keys.includes(k));
    if (filter) setShut(open ? drop : add);
    else setGrouping(key, { open: open ? add(grouping.open) : drop(grouping.open) });
  };
  const selectAll = () => { setOpen(groupKeys(nodes), true); selection.set(list?.map((t) => t.name) ?? []); };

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
      { label: one ? "Open" : `Open ${many}`, disabled: names.length > 20, onSelect: () => names.forEach((n) => openTable(connectionId, schema, n, undefined, !one)) },
      one !== null && { label: "View structure", onSelect: () => openTable(connectionId, schema, one, "schema") },
      { label: one ? "New query from table" : "New queries from tables", disabled: names.length > 20, onSelect: () => openQuery(connectionId, schema, names.map((n) => selectSql(type, n) + ";").join("\n\n")) }, "-",
      { label: one ? "Copy name" : "Copy names", onSelect: () => copyText(names.join("\n")) }, "-",
      full && !views && { label: one ? "Truncate…" : `Truncate ${many}…`, danger: true, onSelect: () => askTableAction(ref, "truncate", names) },
      full && { label: one ? "Drop…" : `Drop ${many}…`, danger: true, onSelect: () => askTableAction(ref, "drop", names) },
    ];
  };
  const blankMenu = (): MenuEntry[] => [{ label: "New query", onSelect: () => openQuery(connectionId, schema) }, { label: "Refresh", onSelect: refresh }, "-",
    ...(groupKeys(nodes).length ? [{ label: "Expand all groups", onSelect: () => setOpen(groupKeys(nodes), true) }, { label: "Collapse all groups", onSelect: () => setOpen(groupKeys(nodes), false) }] : []),
    { label: "Select all", onSelect: selectAll }];
  const groupMenu = (g: TableGroup): MenuEntry[] => {
    const inside = [g.key, ...groupKeys(g.children)], names = g.tables.map((t) => t.name);
    return [
      { label: "Expand all inside", onSelect: () => setOpen(inside, true) }, { label: "Collapse", onSelect: () => setOpen(inside, false) }, "-",
      { label: `Select ${names.length} tables`, onSelect: () => { setOpen(inside, true); selection.set(names); } },
      { label: "Copy names", onSelect: () => copyText(names.join("\n")) },
    ];
  };
  /** The part already shown by the group above is dimmed. */
  const nameOf = (name: string, parent: string) => <span className="min-w-0 flex-1 truncate">{parent && name.length > parent.length ? <><span className="text-soft">{show(name.slice(0, parent.length))}</span>{show(name.slice(parent.length))}</> : show(name)}</span>;
  const render = (list: TableNode[], depth = 0, parent = ""): ReactNode => list.map((n) => {
    const style = { paddingLeft: 6 + depth * 14 };
    if (isGroup(n)) {
      const open = isOpen(n.key), holdsActive = !open && n.tables.some((t) => t.name === activeTable);
      return (
        <li key={`group ${n.key}`}>
          <button type="button" title={n.label} aria-expanded={open} aria-label={`Group ${n.label}, ${n.tables.length} tables`} style={style} onClick={() => setOpen([n.key], !open)} onContextMenu={(e) => onContext(e, `Group ${n.label}`, () => groupMenu(n))}
            className={clsx("flex h-6 w-full items-center gap-1.5 rounded pr-1.5 text-left font-medium hover:bg-hover", holdsActive && "bg-accent-soft")}>
            {open ? <ChevronDown size={12} className="shrink-0 text-faint" aria-hidden /> : <ChevronRight size={12} className="shrink-0 text-faint" aria-hidden />}
            {nameOf(n.label, parent)}
            <span className="shrink-0 text-xs font-normal tabular-nums text-soft">({n.tables.length})</span>
          </button>
          {open && <ul>{render(n.children, depth + 1, `${n.label}_`)}</ul>}
        </li>
      );
    }
    return (
      <li key={n.name}><button type="button" title={n.name} aria-pressed={selection.selected.has(n.name)} style={{ paddingLeft: style.paddingLeft + (grouping.on ? 18 : 0) }} // lines up with group names
        onClick={(e) => { if (!selection.click(n.name, e)) openTable(connectionId, schema, n.name); }} onDoubleClick={() => keepTab(tableTabId(connectionId, schema, n.name))} onContextMenu={(e) => onContext(e, n.name, () => menu(selection.context(n.name)))}
        className={clsx("flex h-6 w-full items-center gap-1.5 rounded pr-1.5 text-left", selection.selected.has(n.name) ? "bg-accent-soft outline-1 -outline-offset-1 outline-accent/60" : n.name === activeTable ? "bg-accent-soft font-medium" : "hover:bg-hover")}>
        {nameOf(n.name, parent)}
        <span className="shrink-0 text-xs tabular-nums text-soft" title={n.estimated && n.rows !== null ? "Estimate from database statistics" : undefined}>{n.kind === "view" ? <Eye size={12} className="text-faint" aria-label="View" /> : formatCount(n.rows, n.estimated)}</span>
      </button></li>
    );
  });
  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => onContext(e, "Tables", blankMenu)}>
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
        <h2 className="min-w-0 flex-1 truncate font-semibold">Tables{data && <span className="font-normal text-soft"> ({data.data.length})</span>}</h2>
        <IconButton label="Refresh tables and row counts" onClick={refresh} disabled={busy}><RefreshCw size={13} className={clsx((busy || isValidating) && "animate-spin")} /></IconButton>
      </div>
      <div className="px-2 pb-2"><Input type="search" className="h-7" aria-label="Search tables" placeholder="Search tables" value={filter} onChange={(e) => { setFilter(e.target.value); setShut([]); }} /></div>
      <div className="shrink-0 space-y-0.5 px-3 pb-2 text-xs">
        <div className="flex h-5 items-center gap-3">
          <label className="flex items-center gap-1.5 whitespace-nowrap"><input type="checkbox" checked={grouping.on} onChange={(e) => setGrouping(key, { on: e.target.checked })} /> Group by name</label>
          {grouping.on && <LevelsInput value={grouping.levels} onChange={(levels) => setGrouping(key, { levels })} />}
        </div>
        <div className="flex h-5 items-center justify-between">
          <label className="flex items-center gap-1.5 whitespace-nowrap" title="Show underscores as spaces. The real names do not change."><input type="checkbox" checked={friendly} onChange={(e) => setGrouping(key, { friendlyTables: e.target.checked })} /> Friendly names</label>
          {differs && <IconButton label="Use the defaults" title="Use the defaults from settings" className="-mr-1 size-5!" onClick={() => setGrouping(key, { on: undefined, levels: undefined, friendlyTables: undefined })}><RotateCcw size={11} /></IconButton>}
        </div>
      </div>
      {(problem || (error && !data)) && <Notice className="mx-2 mb-2">{problem || message(error)}</Notice>}
      <SelectionBar count={selection.selected.size} onClear={selection.clear} />
      <div className="flex-1 overflow-y-auto px-1.5 pb-6">
        {!data && !error ? <div className="p-2"><Spinner /></div> : list && !list.length ? <p className="p-2 text-soft">{filter ? "No tables match." : "This schema has no tables."}</p> : (
          <ul>{render(nodes)}</ul>
        )}
      </div>
      {data && <p className="shrink-0 border-t border-line px-3 py-1.5 text-xs text-soft">{cacheEnabled ? "Cached" : "Read"} {new Date(data.fetchedAt).toLocaleString()}</p>}
    </div>
  );
}

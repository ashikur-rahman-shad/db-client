"use client";
import { Eye, Folder, Layers, PanelLeft, PanelRight, Plus, SquareTerminal, Table2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/api";
import { itemKey, withAbout, within } from "@/lib/tree";
import type { Tree, TreeItem, User } from "@/lib/types";
import { copyText } from "@/lib/clipboard";
import { askConfirm } from "@/stores/overlay";
import { loadSettings } from "@/stores/settings";
import { loadWorkspace, useWorkspace, type ContentTab } from "@/stores/workspace";
import { Button } from "../atoms/Button";
import { DbBadge } from "../atoms/DbBadge";
import { IconButton } from "../atoms/IconButton";
import { Spinner } from "../atoms/Spinner";
import { TabStrip } from "../molecules/TabStrip";
import { WorkspaceTemplate } from "../templates/WorkspaceTemplate";
import { AppHeader } from "./AppHeader";
import { ConnectionTree } from "./ConnectionTree";
import { QueryView } from "./QueryView";
import { TableList } from "./TableList";
import { TableView } from "./TableView";

export function Workspace({ user }: { user: User }) {
  const [loaded, setLoaded] = useState(false);
  const { data: tree } = useSWR<Tree>("/api/tree", fetcher);
  const w = useWorkspace();
  const mounted = useRef(new Set<string>());
  /** Connections by last use, so a folder tab reopens where you were. */
  const recent = useRef<number[]>([]);

  useEffect(() => { void Promise.all([loadWorkspace(user.id), loadSettings(user.id)]).then(() => setLoaded(true)); }, [user.id]);
  const prune = w.prune;
  useEffect(() => { if (loaded && tree) prune(new Map(tree.connections.map((c) => [c.id, c.schemas]))); }, [loaded, tree, prune]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.keys(useWorkspace.getState().dirty).length) e.preventDefault(); };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const info = (id: number) => tree?.connections.find((c) => c.id === id);
  const conn = w.connections.find((c) => c.id === w.active);
  const schema = conn?.schemas.find((s) => s.name === conn.active);
  const tab = schema?.tabs.find((t) => t.id === schema.active);
  const summary = conn && info(conn.id);

  // Opened tabs stay mounted so edits and results survive switching. Restored ones load on first view.
  if (tab && summary) mounted.current.add(tab.id);
  const all = w.connections.flatMap((c) => c.schemas.flatMap((s) => s.tabs.map((t) => ({ c, s, t }))));

  const isDirty = (tabs: ContentTab[]) => tabs.some((t) => w.dirty[t.id]);
  const closing = (tabs: ContentTab[], close: () => void) => {
    const run = () => { for (const t of tabs) mounted.current.delete(t.id); close(); };
    if (!isDirty(tabs)) return run();
    askConfirm({ title: "Close and lose changes?", body: "There are uncommitted changes.", action: "Close", onConfirm: run });
  };

  // Folder levels: one row per folder on the way to the active connection. Only folders with open connections show.
  const items = tree?.items ?? [];
  const isOpen = (id: number) => w.connections.some((c) => c.id === id);
  const openIn = (i: TreeItem): number[] => i.kind === "connection" ? (isOpen(i.id) ? [i.id] : [])
    : items.filter((x) => x.kind === "connection" && isOpen(x.id) && within(items, x.parentId, i.id)).map((x) => x.id);
  const path: TreeItem[] = [];
  for (let i = conn && items.find((x) => x.kind === "connection" && x.id === conn.id); i; i = items.find((x) => x.kind === "folder" && x.id === i!.parentId)) path.unshift(i);
  const levels = (path.length ? path : [null]).map((on) => ({ on, members: items.filter((i) => i.parentId === (on?.parentId ?? null) && openIn(i).length) }));
  const showSchemas = !(summary?.hideSchema && summary.schemas.length === 1);
  const rows = levels.length + (showSchemas ? 2 : 1);

  if (conn && recent.current[0] !== conn.id) recent.current = [conn.id, ...recent.current.filter((x) => x !== conn.id)];
  const activate = (ids: number[]) => {
    const { connections } = useWorkspace.getState();
    const id = recent.current.find((r) => ids.includes(r) && connections.some((c) => c.id === r)) ?? ids.find((x) => connections.some((c) => c.id === x));
    const c = connections.find((x) => x.id === id);
    if (c) w.openSchema(c.id, c.active ?? c.schemas[0].name);
    return !!c;
  };
  const closeConnections = (ids: number[], level: number) => closing(w.connections.filter((c) => ids.includes(c.id)).flatMap((c) => c.schemas.flatMap((s) => s.tabs)), () => {
    ids.forEach((id) => w.closeConnection(id));
    // Stay in the nearest folder that still has something open.
    if (conn && ids.includes(conn.id)) for (let l = level; l >= 0; l--) if (activate(levels[l].members.flatMap(openIn))) break;
  });

  return (
    <WorkspaceTemplate hideLeft={w.hideLeft} hideRight={w.hideRight} header={<AppHeader user={user}
      start={<div className="flex items-center gap-1"><IconButton label={w.hideLeft ? "Show connections" : "Hide connections"} aria-expanded={!w.hideLeft} className="size-7!" onClick={() => w.toggleSide("hideLeft")}><PanelLeft size={15} /></IconButton>
        <Button variant="ghost" aria-pressed={w.previewMode} className={w.previewMode ? "bg-accent-soft text-ink!" : ""} onClick={w.togglePreview}
          title="When on, clicking tables in a schema reuses one tab. Double-click a table or edit it to keep its tab."><Eye size={14} aria-hidden /> Preview mode</Button></div>}
      end={<IconButton label={w.hideRight ? "Show tables" : "Hide tables"} aria-expanded={!w.hideRight} className="-mr-1 size-7!" disabled={!schema} onClick={() => w.toggleSide("hideRight")}><PanelRight size={15} /></IconButton>} />} left={loaded ? <ConnectionTree /> : null}
      right={conn && schema && summary ? <TableList key={`${conn.id}/${schema.name}`} connectionId={conn.id} schema={schema.name} type={summary.type} access={summary.access} cacheEnabled={summary.cacheEnabled} activeTable={tab?.kind === "table" ? tab.table : null} /> : null}>
      {w.connections.length > 0 && tree && levels.map(({ on, members }, l) => {
        const find = (key: string) => members.find((m) => itemKey(m) === key)!;
        const parent = l > 0 ? levels[l - 1].on : null;
        return (
          <TabStrip key={parent ? itemKey(parent) : "top"} row={l} rows={rows} label={parent ? `Folder ${tree.folders.find((f) => f.id === parent.id)?.name}` : "Connections"} active={on && itemKey(on)}
            tabs={members.map((m) => {
              const dirty = isDirty(w.connections.filter((c) => openIn(m).includes(c.id)).flatMap((c) => c.schemas.flatMap((s) => s.tabs)));
              const it = m.kind === "folder" ? tree.folders.find((f) => f.id === m.id) : info(m.id);
              const label = it?.name ?? "", title = withAbout(label, it?.description);
              return m.kind === "folder" ? { id: itemKey(m), label, title, icon: <Folder size={13} aria-hidden className="shrink-0" />, dirty }
                : { id: itemKey(m), label, title, icon: info(m.id) && <DbBadge type={info(m.id)!.type} />, dirty };
            })}
            menu={(key) => { const m = find(key); return m.kind === "connection" && info(m.id)?.access.owner ? [{ label: "Edit connection", onSelect: () => { window.location.href = `/connections/${m.id}/edit`; } }] : []; }}
            onSelect={(key) => activate(openIn(find(key)))} onClose={(keys) => closeConnections(keys.flatMap((k) => openIn(find(k))), l)} />
        );
      })}
      {conn && showSchemas && (
        <TabStrip row={rows - 2} rows={rows} label="Schemas" active={conn.active} tabs={conn.schemas.map((s) => ({ id: s.name, label: s.name, icon: <Layers size={12} aria-hidden />, dirty: isDirty(s.tabs) }))}
          onSelect={(s) => w.openSchema(conn.id, s)} onClose={(names) => closing(conn.schemas.filter((s) => names.includes(s.name)).flatMap((s) => s.tabs), () => names.forEach((n) => w.closeSchema(conn.id, n)))}
          menu={(name) => [{ label: "New query", onSelect: () => w.openQuery(conn.id, name) }, { label: "Copy name", onSelect: () => copyText(name) }]} />
      )}
      {conn && schema && (
        <TabStrip row={rows - 1} rows={rows} label="Tables and queries" active={schema.active}
          tabs={schema.tabs.map((t) => ({ id: t.id, label: t.kind === "table" ? t.table : t.title, preview: t.kind === "table" && t.preview, dirty: !!w.dirty[t.id], icon: t.kind === "table" ? <Table2 size={12} aria-hidden /> : <SquareTerminal size={12} aria-hidden /> }))}
          onKeep={w.keepTab}
          onSelect={(id) => { const t = schema.tabs.find((x) => x.id === id)!; w.showTab(conn.id, schema.name, t.id); }}
          onClose={(ids) => closing(schema.tabs.filter((t) => ids.includes(t.id)), () => ids.forEach((id) => w.closeTab(conn.id, schema.name, id)))}
          menu={(id) => {
            const t = schema.tabs.find((x) => x.id === id)!;
            return t.kind === "query" ? [{ label: "New query", onSelect: () => w.openQuery(conn.id, schema.name) }, { label: "Duplicate query", onSelect: () => w.openQuery(conn.id, schema.name, t.sql) }]
              : [{ label: "View data", onSelect: () => w.openTable(conn.id, schema.name, t.table, "data") }, { label: "View structure", onSelect: () => w.openTable(conn.id, schema.name, t.table, "schema") }, { label: "Copy name", onSelect: () => copyText(t.table) }];
          }}>
          <Button variant="ghost" className="h-[22px] px-1.5 text-xs" onClick={() => w.openQuery(conn.id, schema.name)}><Plus size={12} aria-hidden /> Query</Button>
        </TabStrip>
      )}
      <div className="relative min-h-0 flex-1">
        {all.filter(({ t }) => mounted.current.has(t.id)).map(({ c, s, t }) => {
          const i = info(c.id);
          return i && (
            <div key={t.id} className="absolute inset-0" style={{ display: t.id === tab?.id ? undefined : "none" }}>
              {t.kind === "table" ? <TableView tabId={t.id} connectionId={c.id} schemaName={s.name} table={t.table} type={i.type} view={t.view ?? "data"} access={i.access} />
                : <QueryView tabId={t.id} connectionId={c.id} schema={s.name} type={i.type} access={i.access} sql={t.sql} />}
            </div>
          );
        })}
        {!tab && (
          <div className="grid h-full place-items-center p-6 text-center text-soft">
            {!loaded || !tree ? <Spinner /> : !conn ? <p>{tree.connections.length ? "Choose a connection on the left to see its tables." : "Add a connection to get started."}</p>
              : <p>Choose a table on the right, or open a query tab.</p>}
          </div>
        )}
      </div>
    </WorkspaceTemplate>
  );
}

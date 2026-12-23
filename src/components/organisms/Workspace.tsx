"use client";
import { Plus, SquareTerminal, Table2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/api";
import type { Tree, User } from "@/lib/types";
import { loadWorkspace, useWorkspace, type ContentTab } from "@/stores/workspace";
import { Button } from "../atoms/Button";
import { DbBadge } from "../atoms/DbBadge";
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

  useEffect(() => { void loadWorkspace(user.id).then(() => setLoaded(true)); }, [user.id]);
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
    if (isDirty(tabs) && !confirm("There are uncommitted changes. Close and lose them?")) return;
    for (const t of tabs) mounted.current.delete(t.id);
    close();
  };

  return (
    <WorkspaceTemplate header={<AppHeader user={user} />} left={loaded ? <ConnectionTree /> : null}
      right={conn && schema && summary ? <TableList key={`${conn.id}/${schema.name}`} connectionId={conn.id} schema={schema.name} cacheEnabled={summary.cacheEnabled} activeTable={tab?.kind === "table" ? tab.table : null} /> : null}>
      {w.connections.length > 0 && (
        <TabStrip level="connection" label="Connections" active={conn ? String(conn.id) : null}
          tabs={w.connections.map((c) => ({ id: String(c.id), label: info(c.id)?.name ?? "…", icon: info(c.id) && <DbBadge type={info(c.id)!.type} />, dirty: isDirty(c.schemas.flatMap((s) => s.tabs)) }))}
          onSelect={(id) => { const c = w.connections.find((x) => x.id === Number(id))!; w.openSchema(c.id, c.active ?? c.schemas[0].name); }}
          onClose={(id) => { const c = w.connections.find((x) => x.id === Number(id))!; closing(c.schemas.flatMap((s) => s.tabs), () => w.closeConnection(c.id)); }} />
      )}
      {conn && (
        <TabStrip level="schema" label="Schemas" active={conn.active} tabs={conn.schemas.map((s) => ({ id: s.name, label: s.name, dirty: isDirty(s.tabs) }))}
          onSelect={(s) => w.openSchema(conn.id, s)} onClose={(name) => closing(conn.schemas.find((s) => s.name === name)!.tabs, () => w.closeSchema(conn.id, name))} />
      )}
      {conn && schema && (
        <TabStrip level="content" label="Tables and queries" active={schema.active}
          tabs={schema.tabs.map((t) => ({ id: t.id, label: t.kind === "table" ? t.table : t.title, dirty: !!w.dirty[t.id], icon: t.kind === "table" ? <Table2 size={12} aria-hidden /> : <SquareTerminal size={12} aria-hidden /> }))}
          onSelect={(id) => { const t = schema.tabs.find((x) => x.id === id)!; w.showTab(conn.id, schema.name, t.id); }}
          onClose={(id) => closing(schema.tabs.filter((t) => t.id === id), () => w.closeTab(conn.id, schema.name, id))}>
          <Button variant="ghost" className="h-6" onClick={() => w.openQuery(conn.id, schema.name)}><Plus size={12} aria-hidden /> Query</Button>
        </TabStrip>
      )}
      <div className="relative min-h-0 flex-1">
        {all.filter(({ t }) => mounted.current.has(t.id)).map(({ c, s, t }) => {
          const i = info(c.id);
          return i && (
            <div key={t.id} className="absolute inset-0" style={{ display: t.id === tab?.id ? undefined : "none" }}>
              {t.kind === "table" ? <TableView tabId={t.id} connectionId={c.id} schemaName={s.name} table={t.table} access={i.access} />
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

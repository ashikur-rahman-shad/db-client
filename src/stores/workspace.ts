import { create } from "zustand";
import { persist } from "zustand/middleware";
import { uid } from "@/lib/uid";

export type ContentTab =
  | { id: string; kind: "table"; table: string; view?: "data" | "schema"; /** The next table opened in this schema takes its place. */ preview?: boolean }
  | { id: string; kind: "query"; title: string; sql: string };
export interface SchemaTab { name: string; tabs: ContentTab[]; active: string | null }
export interface ConnectionTab { id: number; schemas: SchemaTab[]; active: string | null }

/** What the user chose for one schema's table list and column headers. Anything missing comes from the settings. `open` holds expanded groups. */
export interface Grouping { on?: boolean; levels?: number; open?: string[]; friendlyTables?: boolean; friendlyColumns?: boolean }
export const schemaKey = (id: number, schema: string) => JSON.stringify([id, schema]);

interface State {
  connections: ConnectionTab[];
  active: number | null;
  closedFolders: number[];
  openConnections: number[];
  hideLeft: boolean;
  hideRight: boolean;
  /** Clicking tables reuses one tab per schema, like VS Code's preview editors. */
  previewMode: boolean;
  /** By schemaKey. */
  grouping: Record<string, Grouping>;
  /** Tabs with uncommitted edits. Not saved across reloads. */
  dirty: Record<string, true>;
  openSchema(id: number, schema: string): void;
  /** `keep` opens a normal tab even in preview mode. */
  openTable(id: number, schema: string, table: string, view?: "data" | "schema", keep?: boolean): void;
  /** Turns a preview tab into a normal one. */
  keepTab(tab: string): void;
  togglePreview(): void;
  setView(tab: string, view: "data" | "schema"): void;
  openQuery(id: number, schema: string, sql?: string): void;
  showTab(id: number, schema: string, tab: string): void;
  setSql(tab: string, sql: string): void;
  closeConnection(id: number): void;
  closeSchema(id: number, schema: string): void;
  closeTab(id: number, schema: string, tab: string): void;
  setDirty(tab: string, dirty: boolean): void;
  toggleFolder(id: number): void;
  setClosedFolders(ids: number[]): void;
  toggleConnection(id: number): void;
  toggleSide(side: "hideLeft" | "hideRight"): void;
  setGrouping(key: string, change: Grouping): void;
  /** Drops tabs whose connection or schema is no longer available. */
  prune(available: Map<number, string[]>): void;
}

const neighbour = <T,>(list: T[], i: number): T | undefined => list[i + 1] ?? list[i - 1];
const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
export const tableTabId = (id: number, schema: string, table: string) => JSON.stringify([id, schema, table]);

const patchTab = (s: State, tab: string, fn: (t: ContentTab) => ContentTab): Partial<State> => ({
  connections: s.connections.map((c) => !c.schemas.some((x) => x.tabs.some((t) => t.id === tab)) ? c : {
    ...c, schemas: c.schemas.map((x) => ({ ...x, tabs: x.tabs.map((t) => (t.id === tab ? fn(t) : t)) })),
  }),
});

export const useWorkspace = create<State>()(persist((set) => {
  const editSchema = (s: State, id: number, schema: string, fn: (t: SchemaTab) => SchemaTab): Partial<State> => {
    const conn = s.connections.find((c) => c.id === id) ?? { id, schemas: [], active: null };
    const tab = conn.schemas.find((x) => x.name === schema) ?? { name: schema, tabs: [], active: null };
    const next = fn(tab);
    const schemas = conn.schemas.includes(tab) ? conn.schemas.map((x) => (x === tab ? next : x)) : [...conn.schemas, next];
    const updated = { ...conn, schemas, active: schema };
    return { active: id, connections: s.connections.includes(conn) ? s.connections.map((c) => (c === conn ? updated : c)) : [...s.connections, updated] };
  };
  return {
    connections: [], active: null, closedFolders: [], openConnections: [], hideLeft: false, hideRight: false, previewMode: false, grouping: {}, dirty: {},
    openSchema: (id, schema) => set((s) => editSchema(s, id, schema, (t) => t)),
    openTable: (id, schema, table, view, keep) => set((s) => editSchema(s, id, schema, (t) => {
      const tabId = tableTabId(id, schema, table), preview = s.previewMode && !keep;
      const old = preview && !t.tabs.some((x) => x.id === tabId) && t.tabs.find((x) => x.kind === "table" && x.preview && !s.dirty[x.id]);
      // Keeps the place and the Data or Schema view of the tab it replaces.
      if (old && old.kind === "table") return { ...t, active: tabId, tabs: t.tabs.map((x) => (x === old ? { ...old, id: tabId, table, view: view ?? old.view } : x)) };
      return { ...t, active: tabId, tabs: t.tabs.some((x) => x.id === tabId)
        ? (view ? t.tabs.map((x) => (x.id === tabId && x.kind === "table" ? { ...x, view } : x)) : t.tabs) : [...t.tabs, { id: tabId, kind: "table", table, view, ...(preview ? { preview } : {}) }] };
    })),
    keepTab: (tab) => set((s) => patchTab(s, tab, (t) => (t.kind === "table" && t.preview ? { ...t, preview: false } : t))),
    // Turning it off keeps what is open.
    togglePreview: () => set((s) => ({ previewMode: !s.previewMode, connections: !s.previewMode ? s.connections : s.connections.map((c) => ({
      ...c, schemas: c.schemas.map((x) => ({ ...x, tabs: x.tabs.map((t) => (t.kind === "table" ? { ...t, preview: false } : t)) })),
    })) })),
    openQuery: (id, schema, sql = "") => set((s) => editSchema(s, id, schema, (t) => {
      const used = t.tabs.flatMap((x) => (x.kind === "query" ? [Number(x.title.replace("Query ", ""))] : []));
      const tab: ContentTab = { id: uid(), kind: "query", title: `Query ${Math.max(0, ...used) + 1}`, sql };
      return { ...t, active: tab.id, tabs: [...t.tabs, tab] };
    })),
    showTab: (id, schema, tab) => set((s) => editSchema(s, id, schema, (t) => ({ ...t, active: tab }))),
    setSql: (tab, sql) => set((s) => patchTab(s, tab, (t) => (t.kind === "query" ? { ...t, sql } : t))),
    setView: (tab, view) => set((s) => patchTab(s, tab, (t) => (t.kind === "table" ? { ...t, view } : t))),
    closeConnection: (id) => set((s) => {
      const i = s.connections.findIndex((c) => c.id === id);
      return { connections: s.connections.filter((c) => c.id !== id), active: s.active === id ? neighbour(s.connections, i)?.id ?? null : s.active };
    }),
    closeSchema: (id, schema) => set((s) => {
      const conn = s.connections.find((c) => c.id === id);
      if (!conn) return s;
      const i = conn.schemas.findIndex((x) => x.name === schema);
      const schemas = conn.schemas.filter((x) => x.name !== schema);
      if (!schemas.length) {
        const at = s.connections.indexOf(conn);
        return { connections: s.connections.filter((c) => c !== conn), active: s.active === id ? neighbour(s.connections, at)?.id ?? null : s.active };
      }
      const active = conn.active === schema ? neighbour(conn.schemas, i)?.name ?? null : conn.active;
      return { connections: s.connections.map((c) => (c === conn ? { ...conn, schemas, active } : c)) };
    }),
    closeTab: (id, schema, tab) => set((s) => editSchema(s, id, schema, (t) => {
      const i = t.tabs.findIndex((x) => x.id === tab);
      return { ...t, tabs: t.tabs.filter((x) => x.id !== tab), active: t.active === tab ? neighbour(t.tabs, i)?.id ?? null : t.active };
    })),
    setDirty: (tab, dirty) => set((s) => {
      if (!!s.dirty[tab] === dirty) return s;
      const { [tab]: _old, ...rest } = s.dirty;
      // Editing a preview tab keeps it.
      return { dirty: dirty ? { ...rest, [tab]: true } : rest, ...(dirty ? patchTab(s, tab, (t) => (t.kind === "table" ? { ...t, preview: false } : t)) : {}) };
    }),
    setClosedFolders: (closedFolders) => set({ closedFolders }),
    toggleFolder: (id) => set((s) => ({ closedFolders: toggle(s.closedFolders, id) })),
    toggleConnection: (id) => set((s) => ({ openConnections: toggle(s.openConnections, id) })),
    toggleSide: (side) => set((s) => ({ [side]: !s[side] })),
    setGrouping: (key, change) => set((s) => ({ grouping: { ...s.grouping, [key]: { ...s.grouping[key], ...change } } })),
    prune: (available) => set((s) => {
      const connections = s.connections.flatMap((c) => {
        const names = available.get(c.id);
        const schemas = c.schemas.filter((x) => names?.includes(x.name));
        return schemas.length ? [{ ...c, schemas, active: schemas.some((x) => x.name === c.active) ? c.active : schemas[0].name }] : [];
      });
      return { connections, active: connections.some((c) => c.id === s.active) ? s.active : connections[0]?.id ?? null };
    }),
  };
}, {
  name: "workspace",
  skipHydration: true, // loaded per user, see useWorkspaceFor
  partialize: ({ connections, active, closedFolders, openConnections, hideLeft, hideRight, previewMode, grouping }) => ({ connections, active, closedFolders, openConnections, hideLeft, hideRight, previewMode, grouping }),
}));

/** Loads the saved tabs of this user, so accounts sharing a browser stay separate.
 *  Do not call setState here first: it would overwrite the saved tabs. */
export async function loadWorkspace(userId: number) {
  useWorkspace.persist.setOptions({ name: `workspace-${userId}` });
  await useWorkspace.persist.rehydrate();
}

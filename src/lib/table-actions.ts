import { mutate } from "swr";
import { askConfirm } from "@/stores/overlay";
import { tableTabId, useWorkspace } from "@/stores/workspace";
import { api, paths } from "./api";
import type { TableAction } from "./types";

export interface TableRef { connectionId: number; schema: string }

/** Asks for the typed confirmation, runs the action, then updates lists and open tabs. */
export function askTableAction({ connectionId, schema }: TableRef, action: TableAction, tables: string[], columns: string[] = []) {
  const one = tables.length === 1 ? tables[0] : null;
  const [verb, detail] = {
    truncate: ["truncate", "All rows are deleted. This cannot be undone."],
    drop: ["drop", "The structure and all data are deleted. This cannot be undone."],
    dropColumns: ["drop", "The data in these columns is deleted. This cannot be undone."],
  }[action];
  const target = action === "dropColumns" ? (columns.length === 1 ? columns[0] : `${columns.length} columns`) : one ?? `${tables.length} tables`;
  const Verb = verb[0].toUpperCase() + verb.slice(1);
  askConfirm({
    title: `${Verb} ${target}?`, action: Verb, phrase: `${verb} ${target.trim()}`,
    body: `${schema}: ${action === "dropColumns" ? `${tables[0]} (${columns.join(", ")})` : tables.join(", ")}\n${detail}`,
    onConfirm: async () => {
      const { done, failed } = await api<{ done: string[]; failed: { table: string; error: string }[] }>(
        `/api/connections/${connectionId}/table-actions`, "POST", { schema, action, tables, columns });
      const w = useWorkspace.getState();
      if (action === "drop") {
        const open = w.connections.find((c) => c.id === connectionId)?.schemas.find((s) => s.name === schema)?.tabs ?? [];
        for (const t of done) { const id = tableTabId(connectionId, schema, t); if (open.some((x) => x.id === id)) w.closeTab(connectionId, schema, id); }
      }
      const rows = new Set(tables.map((t) => paths.rows(connectionId, t)));
      const schemas = new Set(action === "dropColumns" ? tables.map((t) => paths.schema(connectionId, schema, t)) : []);
      await mutate((k) => k === paths.tables(connectionId, schema) || (typeof k === "string" && schemas.has(k)) || (Array.isArray(k) && rows.has(k[0]) && action !== "drop"));
      if (failed.length) throw new Error([done.length ? `Done: ${done.join(", ")}.` : "Nothing was changed.", ...failed.map((f) => `${f.table}: ${f.error}`)].join("\n"));
    },
  });
}

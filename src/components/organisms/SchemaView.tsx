"use client";
import { useMemo } from "react";
import { copyText } from "@/lib/clipboard";
import type { TableSchema } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { onContext } from "@/stores/overlay";

function Section({ title, head, rows, empty, ids, onDrop }: { title: string; head: string[]; rows: React.ReactNode[][]; empty: string; ids: string[]; onDrop?: (ids: string[]) => void }) {
  const selection = useSelection(ids);
  const menu = (id: string) => {
    const names = selection.context(id), one = names.length === 1;
    return [
      { label: one ? "Copy name" : "Copy names", onSelect: () => copyText(names.join("\n")) }, { label: "Copy all names", onSelect: () => copyText(ids.join("\n")) },
      { label: "Select all", onSelect: selection.all }, "-" as const,
      !!onDrop && { label: one ? "Drop column…" : `Drop ${names.length} columns…`, danger: true, disabled: names.length >= ids.length, onSelect: () => onDrop(names) },
    ];
  };
  return (
    <section>
      <h3 className="mb-1.5 font-semibold">{title}{rows.length > 0 && <span className="font-normal text-soft"> ({rows.length})</span>}</h3>
      {!rows.length ? <p className="text-soft">{empty}</p> : (
        <div className="overflow-x-auto rounded border border-line">
          <table className="w-full text-left text-xs">
            <thead className="bg-panel text-soft"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap px-2.5 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} aria-selected={selection.selected.has(ids[i])} onContextMenu={(e) => onContext(e, ids[i], () => menu(ids[i]))} onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }} onClick={(e) => selection.click(ids[i], e)}
              className={`border-t border-line align-top ${selection.selected.has(ids[i]) ? "bg-accent-soft" : ""}`}>{r.map((c, j) => <td key={j} className="max-w-md break-words px-2.5 py-1">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
const code = (s: string | null) => s && <span className="font-mono">{s}</span>;

export function SchemaView({ schema, onDropColumns }: { schema: TableSchema; onDropColumns?: (columns: string[]) => void }) {
  const ids = useMemo(() => ({ columns: schema.columns.map((c) => c.name), fks: schema.foreignKeys.map((f) => f.name), cons: schema.constraints.map((k) => k.name), idx: schema.indexes.map((i) => i.name) }), [schema]);
  const fkOf = (name: string) => schema.foreignKeys.filter((f) => f.columns.includes(name)).map((f) => `${f.refTable}.${f.refColumns[f.columns.indexOf(name)]}`).join(", ");
  return (
    <div className="h-full space-y-6 overflow-y-auto p-4">
      <Section title="Columns" ids={ids.columns} onDrop={onDropColumns} empty="No columns." head={["Column", "Type", "Nullable", "Default", "Allowed values", "References", "Comment"]}
        rows={schema.columns.map((c) => [
          <span key="n" className="font-mono font-medium">{c.name}{schema.primaryKey.includes(c.name) && <span className="ml-1.5 rounded bg-accent-soft px-1 font-sans text-[10px]">PK</span>}</span>,
          code(c.type), c.nullable ? "Yes" : "No", c.auto && !c.default ? <span className="text-soft">Set by database</span> : code(c.default), c.enumValues?.join(", "), code(fkOf(c.name)), c.comment,
        ])} />
      <Section title="Foreign keys" ids={ids.fks} empty="No foreign keys." head={["Name", "Columns", "References"]}
        rows={schema.foreignKeys.map((f) => [code(f.name), code(f.columns.join(", ")), code(`${f.refSchema}.${f.refTable} (${f.refColumns.join(", ")})`)])} />
      <Section title="Constraints" ids={ids.cons} empty="No constraints." head={["Name", "Type", "Definition"]} rows={schema.constraints.map((k) => [code(k.name), k.type, code(k.definition)])} />
      <Section title="Indexes" ids={ids.idx} empty="No indexes." head={["Name", "Columns", "Unique", "Type"]} rows={schema.indexes.map((i) => [code(i.name), code(i.columns.join(", ")), i.unique ? "Yes" : "No", i.type])} />
    </div>
  );
}

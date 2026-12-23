"use client";
import clsx from "clsx";
import { ChevronDown, ChevronRight, Folder as FolderIcon, FolderPlus, Layers, Plus } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { api, fetcher, message } from "@/lib/api";
import type { ConnectionSummary, Tree, TreeItem } from "@/lib/types";
import { useWorkspace } from "@/stores/workspace";
import { DbBadge } from "../atoms/DbBadge";
import { IconButton } from "../atoms/IconButton";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { Menu, type MenuItem } from "../molecules/Menu";
import { NameDialog, type NameDialogProps } from "../molecules/NameDialog";
import { ShareDialog } from "./ShareDialog";

type Where = "before" | "inside" | "after";
const same = (a: TreeItem, b: TreeItem) => a.kind === b.kind && a.id === b.id;

/** True when `id` is `folder` or sits somewhere below it. */
function within(items: TreeItem[], id: number | null, folder: number): boolean {
  for (let p = id; p !== null; p = items.find((i) => i.kind === "folder" && i.id === p)?.parentId ?? null) if (p === folder) return true;
  return false;
}
export function moveItem(items: TreeItem[], item: TreeItem, target: TreeItem | null, where: Where): TreeItem[] {
  if (target && same(item, target)) return items;
  const parentId = !target ? null : where === "inside" ? target.id : target.parentId;
  if (item.kind === "folder" && within(items, parentId, item.id)) return items;
  const rest = items.filter((i) => !same(i, item));
  const at = !target || where === "inside" ? rest.length : rest.findIndex((i) => same(i, target)) + (where === "after" ? 1 : 0);
  return rest.toSpliced(at, 0, { ...item, parentId });
}

export function ConnectionTree() {
  const { data, error, mutate } = useSWR<Tree>("/api/tree", fetcher);
  const { closedFolders, openConnections, active, connections: tabs, toggleFolder, toggleConnection, openSchema } = useWorkspace();
  const [drag, setDrag] = useState<TreeItem | null>(null);
  const [over, setOver] = useState<{ key: string; where: Where } | null>(null);
  const [dialog, setDialog] = useState<Omit<NameDialogProps, "onClose"> | null>(null);
  const [sharing, setSharing] = useState<ConnectionSummary | null>(null);
  const [problem, setProblem] = useState("");

  if (error) return <Notice className="m-2">{message(error)}</Notice>;
  if (!data) return <div className="p-3"><Spinner /></div>;
  const { items } = data;
  const activeSchema = tabs.find((t) => t.id === active)?.active;

  const act = async (fn: () => Promise<unknown>) => { try { await fn(); setProblem(""); } catch (e) { setProblem(message(e)); } await mutate(); };
  const arrange = (next: TreeItem[]) => {
    if (next === items) return;
    void act(() => mutate(api<Tree>("/api/tree", "PUT", { items: next }), { optimisticData: { ...data, items: next }, revalidate: false }));
  };
  const siblings = (i: TreeItem) => items.filter((x) => x.parentId === i.parentId);
  const step = (i: TreeItem, by: -1 | 1) => {
    const list = siblings(i);
    const other = list[list.findIndex((x) => same(x, i)) + by];
    if (other) arrange(moveItem(items, i, other, by < 0 ? "before" : "after"));
  };
  const moveMenu = (i: TreeItem): MenuItem[] => {
    const list = siblings(i), at = list.findIndex((x) => same(x, i));
    return [
      { label: "Move up", disabled: at === 0, onSelect: () => step(i, -1) },
      { label: "Move down", disabled: at === list.length - 1, onSelect: () => step(i, 1) },
      ...(i.parentId !== null ? [{ label: "Move out of folder", onSelect: () => { const p = items.find((x) => x.kind === "folder" && x.id === i.parentId)!; arrange(moveItem(items, i, p, "after")); } }] : []),
    ];
  };
  const newFolder = (parentId: number | null) => setDialog({ title: parentId ? "New subfolder" : "New folder", label: "Folder name", action: "Create", onSubmit: (name) => api("/api/folders", "POST", { name, parentId }) });

  const row = (item: TreeItem, depth: number, extra: { active?: boolean; expandable: boolean; expanded: boolean }, content: React.ReactNode, onClick: () => void, onToggle: () => void, menu: React.ReactNode) => {
    const key = `${item.kind}${item.id}`;
    const zone = over?.key === key ? over.where : null;
    return (
      <div draggable data-tree-row={key}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", key); setDrag(item); }}
        onDragEnd={() => { setDrag(null); setOver(null); }}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault(); e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
          const where: Where = item.kind === "folder" ? (y < 0.25 ? "before" : y > 0.75 ? "after" : "inside") : y < 0.5 ? "before" : "after";
          if (over?.key !== key || over.where !== where) setOver({ key, where });
        }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (drag && over) arrange(moveItem(items, drag, item, over.where)); setDrag(null); setOver(null); }}
        style={{ paddingLeft: depth * 14 + 4 }}
        className={clsx("group relative flex h-7 items-center gap-1 rounded pr-1", extra.active ? "bg-accent-soft" : "hover:bg-hover", zone === "inside" && "outline-2 outline-accent",
          zone === "before" && "shadow-[0_-2px_0_var(--accent)]", zone === "after" && "shadow-[0_2px_0_var(--accent)]", drag && same(drag, item) && "opacity-40")}>
        {extra.expandable
          ? <button type="button" aria-label={extra.expanded ? "Collapse" : "Expand"} aria-expanded={extra.expanded} onClick={onToggle} className="rounded text-faint hover:text-ink">{extra.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
          : <span className="w-3.5" />}
        <button type="button" onClick={onClick} className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left">{content}</button>
        {menu}
      </div>
    );
  };

  const render = (parentId: number | null, depth: number): React.ReactNode => items.filter((i) => i.parentId === parentId).map((item) => {
    if (item.kind === "folder") {
      const f = data.folders.find((x) => x.id === item.id);
      if (!f) return null;
      const open = !closedFolders.includes(f.id);
      return (
        <li key={`f${f.id}`}>
          {row(item, depth, { expandable: true, expanded: open }, <><FolderIcon size={14} className="shrink-0 text-soft" aria-hidden /><span className="truncate font-medium">{f.name}</span></>, () => toggleFolder(f.id), () => toggleFolder(f.id),
            <Menu label={`Actions for folder ${f.name}`} className="opacity-0 focus:opacity-100 group-hover:opacity-100" items={[
              { label: "New subfolder", onSelect: () => newFolder(f.id) },
              { label: "Rename", onSelect: () => setDialog({ title: "Rename folder", label: "Folder name", action: "Rename", initial: f.name, onSubmit: (name) => api(`/api/folders/${f.id}`, "PATCH", { name }) }) },
              ...moveMenu(item),
              { label: "Delete folder", danger: true, onSelect: () => confirm(`Delete the folder "${f.name}"? What is inside moves up one level.`) && act(() => api(`/api/folders/${f.id}`, "DELETE")) },
            ]} />)}
          {open && <ul>{render(f.id, depth + 1)}{!items.some((i) => i.parentId === f.id) && <li style={{ paddingLeft: depth * 14 + 40 }} className="py-0.5 text-xs text-faint">Empty</li>}</ul>}
        </li>
      );
    }
    const c = data.connections.find((x) => x.id === item.id);
    if (!c) return null;
    const single = c.schemas.length === 1;
    const open = !single && openConnections.includes(c.id);
    return (
      <li key={`c${c.id}`}>
        {row(item, depth, { active: active === c.id, expandable: !single, expanded: open },
          <><DbBadge type={c.type} /><span className="truncate" title={c.access.owner ? c.name : `${c.name}, shared by ${c.ownerName}`}>{c.name}</span>{!c.access.owner && <span className="shrink-0 text-xs text-faint">shared</span>}</>,
          () => (single ? openSchema(c.id, c.schemas[0]) : toggleConnection(c.id)), () => toggleConnection(c.id),
          <Menu label={`Actions for ${c.name}`} className="opacity-0 focus:opacity-100 group-hover:opacity-100" items={[
            ...(c.access.owner ? [{ label: "Edit", onSelect: () => { window.location.href = `/connections/${c.id}/edit`; } }, { label: "Share", onSelect: () => setSharing(c) }] : []),
            ...moveMenu(item),
            ...(c.access.owner ? [{ label: "Delete connection", danger: true, onSelect: () => { if (confirm(`Delete the connection "${c.name}"? Everyone it is shared with loses it too. The database itself is not touched.`)) void act(() => api(`/api/connections/${c.id}`, "DELETE")); } }] : []),
          ]} />)}
        {open && <ul>{c.schemas.map((s) => (
          <li key={s}><button type="button" onClick={() => openSchema(c.id, s)} style={{ paddingLeft: depth * 14 + 28 }}
            className={clsx("flex h-6 w-full items-center gap-1.5 rounded pr-2 text-left", active === c.id && activeSchema === s ? "font-medium text-accent" : "text-soft hover:bg-hover hover:text-ink")}>
            <Layers size={12} aria-hidden className="shrink-0" /><span className="truncate">{s}</span></button></li>
        ))}</ul>}
      </li>
    );
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
        <h2 className="flex-1 font-semibold">Connections</h2>
        <IconButton label="New folder" onClick={() => newFolder(null)}><FolderPlus size={14} /></IconButton>
        <a href="/connections/new" aria-label="New connection" title="New connection" className="inline-flex size-6 items-center justify-center rounded text-soft hover:bg-hover hover:text-ink"><Plus size={15} /></a>
      </div>
      {problem && <Notice className="mx-2">{problem}</Notice>}
      <div className="flex-1 overflow-y-auto px-1.5 pb-8" onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(null); } }} onDrop={(e) => { e.preventDefault(); if (drag) arrange(moveItem(items, drag, null, "after")); setDrag(null); }}>
        {items.length ? <ul>{render(null, 0)}</ul> : <p className="p-3 text-soft">No connections yet. <a href="/connections/new" className="font-medium text-accent underline">Add the first one</a></p>}
      </div>
      {dialog && <NameDialog {...dialog} onClose={() => { setDialog(null); void mutate(); }} />}
      {sharing && <ShareDialog connection={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}

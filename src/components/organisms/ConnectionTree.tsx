"use client";
import clsx from "clsx";
import { ChevronDown, ChevronRight, Folder as FolderIcon, FolderPlus, Layers, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { api, fetcher, message } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { itemKey, moveItems, same, withAbout, within, type Where } from "@/lib/tree";
import type { ConnectionSummary, Tree, TreeItem } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { askConfirm, onContext, type Choice, type MenuEntry } from "@/stores/overlay";
import { useWorkspace } from "@/stores/workspace";
import { DbBadge } from "../atoms/DbBadge";
import { IconButton } from "../atoms/IconButton";
import { Notice } from "../atoms/Notice";
import { SelectionBar } from "../atoms/SelectionBar";
import { Spinner } from "../atoms/Spinner";
import { Menu } from "../molecules/Menu";
import { NameDialog, type NameDialogProps } from "../molecules/NameDialog";
import { ShareDialog } from "./ShareDialog";

const NO_ITEMS: TreeItem[] = [];
const go = (url: string) => { window.location.href = url; };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Takes only the space the name leaves free. */
const About = ({ text }: { text: string }) => text ? <span className="min-w-0 flex-1 basis-0 truncate text-xs text-soft" title={text}>{text}</span> : null;

export function ConnectionTree() {
  const { data, error, mutate } = useSWR<Tree>("/api/tree", fetcher);
  const w = useWorkspace();
  const { closedFolders, openConnections, active } = w;
  const [drag, setDrag] = useState<TreeItem[] | null>(null);
  const [over, setOver] = useState<{ key: string; where: Where } | null>(null);
  const [dialog, setDialog] = useState<Omit<NameDialogProps, "onClose"> | null>(null);
  const [sharing, setSharing] = useState<ConnectionSummary | null>(null);
  const [problem, setProblem] = useState("");

  const items = data?.items ?? NO_ITEMS;
  /** Keys in the order they appear, for Shift ranges. Collapsed content is left out. */
  const visible = useMemo(() => {
    const walk = (parentId: number | null): string[] => items.filter((i) => i.parentId === parentId)
      .flatMap((i) => [itemKey(i), ...(i.kind === "folder" && !closedFolders.includes(i.id) ? walk(i.id) : [])]);
    return walk(null);
  }, [items, closedFolders]);
  const selection = useSelection(visible);

  if (error) return <Notice className="m-2">{message(error)}</Notice>;
  if (!data) return <div className="p-3"><Spinner /></div>;
  const activeSchema = w.connections.find((t) => t.id === active)?.active;
  const connectionOf = (i: TreeItem) => data.connections.find((c) => c.id === i.id);
  const folderName = (id: number) => data.folders.find((f) => f.id === id)?.name ?? "";

  const act = async (fn: () => Promise<unknown>) => { try { await fn(); setProblem(""); } catch (e) { setProblem(message(e)); } await mutate(); };
  const arrange = (next: TreeItem[]) => {
    if (next === items) return;
    void act(() => mutate(api<Tree>("/api/tree", "PUT", { items: next }), { optimisticData: { ...data, items: next }, revalidate: false }));
  };
  const newFolder = (parentId: number | null, contents: TreeItem[] = []) => setDialog({
    title: parentId ? `New folder in ${folderName(parentId)}` : "New folder", label: "Folder name", action: "Create", description: "",
    onSubmit: async (name, description) => {
      const { id } = await api<{ id: number }>("/api/folders", "POST", { name, description, parentId });
      if (!contents.length) return;
      const folder: TreeItem = { kind: "folder", id, parentId };
      await api("/api/tree", "PUT", { items: moveItems([folder, ...items], contents, folder, "inside") });
      selection.clear();
    },
  });

  function askDelete(targets: TreeItem[]) {
    const folders = targets.filter((i) => i.kind === "folder");
    const picked = targets.flatMap((i) => (i.kind === "connection" ? connectionOf(i) ?? [] : [])).filter((c) => c.access.owner);
    const inFolders = items.filter((i) => folders.some((f) => within(items, i.parentId, f.id)));
    const inside = inFolders.flatMap((i) => (i.kind === "connection" ? connectionOf(i) ?? [] : [])).filter((c) => !picked.includes(c));
    const owned = inside.filter((c) => c.access.owner), shared = inside.length - owned.length;
    const pickedPhrase = !picked.length ? undefined : picked.length === 1 ? `delete ${picked[0].name.trim()}` : `delete ${picked.length} connections`;
    const what = targets.length > 1 ? plural(targets.length, "item") : folders.length ? `folder "${folderName(folders[0].id)}"` : `connection "${picked[0].name}"`;
    const them = folders.length > 1 ? "folders" : "folder";
    const all = [...picked, ...owned];
    const choices: Choice[] | undefined = inFolders.some((i) => !targets.some((t) => same(t, i))) ? [
      { label: `Delete only the ${them}`, detail: "What is inside moves up one level.", phrase: pickedPhrase },
      { label: owned.length ? `Delete the ${them} and the connections inside` : `Delete the ${them} and everything inside`,
        detail: [owned.length ? `Deletes ${plural(owned.length, "connection")}: ${owned.map((c) => c.name).join(", ")}.` : "Subfolders are deleted too.",
          shared && `${plural(shared, "connection")} shared with you ${shared === 1 ? "is" : "are"} kept and moved to the top level.`].filter(Boolean).join(" "),
        phrase: all.length ? "delete with connections" : undefined },
    ] : undefined;
    askConfirm({
      title: `Delete ${what}?`, action: "Delete", phrase: pickedPhrase, choices,
      body: all.length > 0 && <>
        {picked.length > 0 && <p>Connections to delete: <strong>{picked.map((c) => c.name).join(", ")}</strong></p>}
        <p className="text-soft">People a deleted connection is shared with lose it too. The databases themselves are not touched.</p>
      </>,
      onConfirm: async (choice) => {
        await api("/api/tree/delete", "POST", { folders: folders.map((f) => f.id), connections: picked.map((c) => c.id), contents: choice === 1 });
        selection.clear();
        await mutate();
      },
    });
  }

  const folderIds = data.folders.map((f) => f.id);
  const blankMenu = (): (MenuEntry | false)[] => [
    { label: "New connection", onSelect: () => go("/connections/new") }, { label: "New folder", onSelect: () => newFolder(null) }, "-",
    { label: "Select all", disabled: !items.length, onSelect: selection.all },
    { label: "Expand all folders", disabled: !closedFolders.length, onSelect: () => w.setClosedFolders([]) }, { label: "Collapse all folders", disabled: !folderIds.length, onSelect: () => w.setClosedFolders(folderIds) },
  ];
  function itemMenu(item: TreeItem, targets: TreeItem[]): (MenuEntry | false | undefined)[] {
    const deletable = targets.filter((i) => i.kind === "folder" || connectionOf(i)?.access.owner);
    if (targets.length > 1) return [
      { label: `New folder with ${targets.length} items`, onSelect: () => newFolder(item.parentId, targets) },
      { label: "Move to top level", disabled: targets.every((i) => i.parentId === null), onSelect: () => arrange(moveItems(items, targets, null, "after")) },
      { label: "Copy names", onSelect: () => copyText(targets.map((i) => (i.kind === "folder" ? folderName(i.id) : connectionOf(i)?.name)).join("\n")) }, "-",
      { label: `Delete ${plural(deletable.length, "item")}…`, danger: true, disabled: !deletable.length, onSelect: () => askDelete(deletable) },
    ];
    const list = items.filter((x) => x.parentId === item.parentId), at = list.findIndex((x) => same(x, item));
    const parent = items.find((x) => x.kind === "folder" && x.id === item.parentId);
    const move: (MenuEntry | false)[] = ["-",
      { label: "Move up", disabled: at === 0, onSelect: () => arrange(moveItems(items, [item], list[at - 1], "before")) },
      { label: "Move down", disabled: at === list.length - 1, onSelect: () => arrange(moveItems(items, [item], list[at + 1], "after")) },
      !!parent && { label: "Move out of folder", onSelect: () => arrange(moveItems(items, [item], parent, "after")) }, "-",
    ];
    if (item.kind === "folder") return [
      { label: "New connection here", onSelect: () => go(`/connections/new?folder=${item.id}`) },
      { label: "New subfolder", onSelect: () => newFolder(item.id) },
      { label: "Edit name and description", onSelect: () => setDialog({ title: "Edit folder", label: "Folder name", action: "Save", initial: folderName(item.id), description: data!.folders.find((f) => f.id === item.id)?.description ?? "",
        onSubmit: (name, description) => api(`/api/folders/${item.id}`, "PATCH", { name, description }) }) },
      ...move, { label: "Delete folder…", danger: true, onSelect: () => askDelete([item]) },
    ];
    const c = connectionOf(item);
    if (!c) return [];
    const only = c.schemas.length === 1 ? c.schemas[0] : null;
    return [
      only !== null ? { label: "Open", onSelect: () => w.openSchema(c.id, only) } : { label: openConnections.includes(c.id) ? "Hide schemas" : "Show schemas", onSelect: () => w.toggleConnection(c.id) },
      only !== null && { label: "New query", onSelect: () => w.openQuery(c.id, only) },
      { label: "Copy name", onSelect: () => copyText(c.name) }, "-",
      c.access.owner && { label: "Edit name and description", onSelect: () => setDialog({ title: "Edit connection", label: "Name", action: "Save", initial: c.name, description: c.description, descriptionHint: "Everyone you share this with can read it.",
        onSubmit: (name, description) => api(`/api/connections/${c.id}`, "PATCH", { name, description }) }) },
      c.access.owner && { label: "Edit connection", onSelect: () => go(`/connections/${c.id}/edit`) }, c.access.owner && { label: "Share", onSelect: () => setSharing(c) },
      ...move, c.access.owner && { label: "Delete connection…", danger: true, onSelect: () => askDelete([item]) },
    ];
  }
  const pickedItems = (ids: string[]) => items.filter((i) => ids.includes(itemKey(i)));

  const row = (item: TreeItem, depth: number, name: string, state: { active?: boolean; expandable: boolean; expanded: boolean }, content: React.ReactNode, onClick: () => void, onToggle: () => void) => {
    const key = itemKey(item);
    const zone = over?.key === key ? over.where : null;
    const chosen = selection.selected.has(key);
    return (
      <div draggable data-tree-row={key} aria-selected={chosen}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", key); setDrag(chosen ? pickedItems([...selection.selected]) : [item]); }}
        onDragEnd={() => { setDrag(null); setOver(null); }}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault(); e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
          const where: Where = item.kind === "folder" ? (y < 0.25 ? "before" : y > 0.75 ? "after" : "inside") : y < 0.5 ? "before" : "after";
          if (over?.key !== key || over.where !== where) setOver({ key, where });
        }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (drag && over) arrange(moveItems(items, drag, item, over.where)); setDrag(null); setOver(null); }}
        onContextMenu={(e) => onContext(e, name, () => itemMenu(item, pickedItems(selection.context(key))))}
        style={{ paddingLeft: depth * 14 + 4 }}
        className={clsx("group relative flex h-7 items-center gap-1 rounded pr-1", chosen ? "bg-accent-soft outline-1 -outline-offset-1 outline-accent/60" : state.active ? "bg-accent-soft" : "hover:bg-hover", zone === "inside" && "outline-2 outline-accent",
          zone === "before" && "shadow-[0_-2px_0_var(--accent)]", zone === "after" && "shadow-[0_2px_0_var(--accent)]", drag?.some((d) => same(d, item)) && "opacity-40")}>
        {state.expandable
          ? <button type="button" aria-label={state.expanded ? "Collapse" : "Expand"} aria-expanded={state.expanded} onClick={onToggle} className="rounded text-faint hover:text-ink">{state.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
          : <span className="w-3.5" />}
        <button type="button" onClick={(e) => { if (!selection.click(key, e)) onClick(); }} className="flex h-full min-w-0 flex-1 select-none items-center gap-1.5 text-left">{content}</button>
        <Menu label={`Actions for ${item.kind === "folder" ? "folder " : ""}${name}`} className="opacity-0 focus:opacity-100 group-hover:opacity-100" items={() => itemMenu(item, chosen ? pickedItems([...selection.selected]) : [item])} />
      </div>
    );
  };

  const render = (parentId: number | null, depth: number): React.ReactNode => items.filter((i) => i.parentId === parentId).map((item) => {
    if (item.kind === "folder") {
      const f = data.folders.find((x) => x.id === item.id);
      if (!f) return null;
      const open = !closedFolders.includes(f.id), toggle = () => w.toggleFolder(f.id);
      return (
        <li key={`f${f.id}`}>
          {row(item, depth, f.name, { expandable: true, expanded: open }, <><FolderIcon size={14} className="shrink-0 text-soft" aria-hidden /><span className="truncate font-medium" title={withAbout(f.name, f.description)}>{f.name}</span><About text={f.description} /></>, toggle, toggle)}
          {open && <ul>{render(f.id, depth + 1)}{!items.some((i) => i.parentId === f.id) && <li style={{ paddingLeft: depth * 14 + 40 }} className="py-0.5 text-xs text-faint">Empty</li>}</ul>}
        </li>
      );
    }
    const c = connectionOf(item);
    if (!c) return null;
    const single = c.schemas.length === 1;
    const open = !single && openConnections.includes(c.id);
    return (
      <li key={`c${c.id}`}>
        {row(item, depth, c.name, { active: active === c.id, expandable: !single, expanded: open },
          <><DbBadge type={c.type} /><span className="truncate" title={withAbout(c.access.owner ? c.name : `${c.name}, shared by ${c.ownerName}`, c.description)}>{c.name}</span>{!c.access.owner && <span className="shrink-0 text-xs text-faint">shared</span>}<About text={c.description} /></>,
          () => (single ? w.openSchema(c.id, c.schemas[0]) : w.toggleConnection(c.id)), () => w.toggleConnection(c.id))}
        {open && <ul>{c.schemas.map((s) => (
          <li key={s}><button type="button" onClick={() => w.openSchema(c.id, s)} style={{ paddingLeft: depth * 14 + 28 }}
            onContextMenu={(e) => onContext(e, s, () => [{ label: "Open", onSelect: () => w.openSchema(c.id, s) }, { label: "New query", onSelect: () => w.openQuery(c.id, s) }, { label: "Copy name", onSelect: () => copyText(s) }])}
            className={clsx("flex h-6 w-full items-center gap-1.5 rounded pr-2 text-left", active === c.id && activeSchema === s ? "font-medium text-accent" : "text-soft hover:bg-hover hover:text-ink")}>
            <Layers size={12} aria-hidden className="shrink-0" /><span className="truncate">{s}</span></button></li>
        ))}</ul>}
      </li>
    );
  });

  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => onContext(e, "Connections", blankMenu)}>
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
        <h2 className="flex-1 font-semibold">Connections</h2>
        <IconButton label="New folder" onClick={() => newFolder(null)}><FolderPlus size={14} /></IconButton>
        <a href="/connections/new" aria-label="New connection" title="New connection" className="inline-flex size-6 items-center justify-center rounded text-soft hover:bg-hover hover:text-ink"><Plus size={15} /></a>
      </div>
      {problem && <Notice className="mx-2">{problem}</Notice>}
      <SelectionBar count={selection.selected.size} onClear={selection.clear} />
      <div className="flex-1 overflow-y-auto px-1.5 pb-8" onClick={(e) => e.target === e.currentTarget && selection.clear()}
        onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(null); } }} onDrop={(e) => { e.preventDefault(); if (drag) arrange(moveItems(items, drag, null, "after")); setDrag(null); }}>
        {items.length ? <ul>{render(null, 0)}</ul> : <p className="p-3 text-soft">No connections yet. <a href="/connections/new" className="font-medium text-accent underline">Add the first one</a></p>}
      </div>
      {dialog && <NameDialog {...dialog} onClose={() => { setDialog(null); void mutate(); }} />}
      {sharing && <ShareDialog connection={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}

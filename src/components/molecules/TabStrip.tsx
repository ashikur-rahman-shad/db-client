"use client";
import clsx from "clsx";
import { X } from "lucide-react";
import { onContext, type MenuEntry } from "@/stores/overlay";

export interface TabItem { id: string; label: string; icon?: React.ReactNode; dirty?: boolean; title?: string }
const LEVEL = {
  connection: { bar: "bg-panel border-b border-line pt-1 px-1 gap-0.5", tab: "h-8 rounded-t border border-b-0 px-2.5", on: "border-line bg-bg font-semibold", off: "border-transparent text-soft hover:bg-hover" },
  schema: { bar: "gap-1 px-2 py-1", tab: "h-6 rounded-full px-2.5 text-xs", on: "bg-accent-soft font-medium", off: "text-soft hover:bg-hover" },
  content: { bar: "border-b border-line px-2 gap-1", tab: "h-8 border-b-2 px-2", on: "border-accent font-medium", off: "border-transparent text-soft hover:text-ink" },
};

export function TabStrip({ level, label, tabs, active, onSelect, onClose, menu, children }: {
  level: keyof typeof LEVEL; label: string; tabs: TabItem[]; active: string | null;
  onSelect: (id: string) => void; onClose: (ids: string[]) => void; menu?: (id: string) => MenuEntry[]; children?: React.ReactNode;
}) {
  const s = LEVEL[level];
  return (
    <div role="tablist" aria-label={label} className={clsx("flex shrink-0 items-center overflow-x-auto [scrollbar-width:thin]", s.bar)}>
      {tabs.map((t) => (
        <div key={t.id} className={clsx("flex shrink-0 items-center gap-1.5", s.tab, t.id === active ? s.on : s.off)} onAuxClick={(e) => e.button === 1 && onClose([t.id])}
          onContextMenu={(e) => onContext(e, `Tab ${t.label}`, () => {
            const ids = tabs.map((x) => x.id), right = ids.slice(ids.indexOf(t.id) + 1);
            return [...(menu?.(t.id) ?? []), "-", { label: "Close", onSelect: () => onClose([t.id]) }, { label: "Close others", disabled: ids.length < 2, onSelect: () => onClose(ids.filter((x) => x !== t.id)) },
              { label: "Close to the right", disabled: !right.length, onSelect: () => onClose(right) }, { label: "Close all", onSelect: () => onClose(ids) }];
          })}>
          <button type="button" role="tab" aria-selected={t.id === active} title={t.title ?? t.label} onClick={() => onSelect(t.id)} className="flex h-full max-w-52 items-center gap-1.5">
            {t.icon}<span className="truncate">{t.label}</span>
            {t.dirty && <span className="size-1.5 rounded-full bg-amber-500" title="Uncommitted changes" />}
          </button>
          <button type="button" aria-label={`Close ${t.label}`} onClick={() => onClose([t.id])} className="rounded p-0.5 text-faint hover:bg-hover hover:text-ink"><X size={11} /></button>
        </div>
      ))}
      {children}
    </div>
  );
}

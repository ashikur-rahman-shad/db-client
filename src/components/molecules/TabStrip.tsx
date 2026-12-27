"use client";
import clsx from "clsx";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { onContext, type MenuEntry } from "@/stores/overlay";

export interface TabItem { id: string; label: string; icon?: React.ReactNode; dirty?: boolean; title?: string; /** Shown in italics; a double click keeps it. */ preview?: boolean }

/** Rows alternate between two close shades, counted from the bottom so the last one meets the content area. */
const shade = (row: number, rows: number) => ((rows - row) % 2 ? "var(--strip)" : "var(--bg)");

export function TabStrip({ row, rows, label, tabs, active, onSelect, onClose, onKeep, menu, children }: {
  /** Position of this row from the top, and how many rows there are. */
  row: number; rows: number; label: string; tabs: TabItem[]; active: string | null;
  onSelect: (id: string) => void; onClose: (ids: string[]) => void; onKeep?: (id: string) => void; menu?: (id: string) => MenuEntry[]; children?: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const ids = tabs.map((t) => t.id);
  useEffect(() => { bar.current?.querySelector("[data-active=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [active, ids.length]);
  return (
    // The bottom line is an inset shadow, so the active tab can cover it.
    <div ref={bar} role="tablist" aria-label={label} style={{ background: shade(row, rows) }}
      className="flex shrink-0 items-end gap-0.5 overflow-x-auto px-1.5 pt-0.5 shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t.id === active;
        return (
          <div key={t.id} data-active={on} /* An active tab has the colour of the row it opens. */ style={{ background: shade(on ? row + 1 : row, rows) }} onAuxClick={(e) => e.button === 1 && onClose([t.id])}
            className={clsx("relative flex h-[22px] shrink-0 items-center gap-1 rounded-t border px-2 text-xs",
              on ? "border-faint/40 border-b-transparent font-semibold before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:rounded-t before:bg-accent" : "border-faint/30 border-b-line text-soft hover:text-ink")}
            onContextMenu={(e) => onContext(e, `Tab ${t.label}`, () => {
              const right = ids.slice(ids.indexOf(t.id) + 1);
              return [...(t.preview && onKeep ? [{ label: "Keep open", onSelect: () => onKeep(t.id) }] : []), ...(menu?.(t.id) ?? []), "-", { label: "Close", onSelect: () => onClose([t.id]) }, { label: "Close others", disabled: ids.length < 2, onSelect: () => onClose(ids.filter((x) => x !== t.id)) },
                { label: "Close to the right", disabled: !right.length, onSelect: () => onClose(right) }, { label: "Close all", onSelect: () => onClose(ids) }];
            })}>
            <button type="button" role="tab" aria-selected={on} title={t.preview ? `${t.title ?? t.label} (preview, double-click to keep open)` : t.title ?? t.label} onClick={() => onSelect(t.id)} onDoubleClick={() => t.preview && onKeep?.(t.id)} className="flex h-full max-w-52 items-center gap-1">
              {t.icon}<span className={clsx("truncate", t.preview && "pr-0.5 italic")}>{t.label}</span>
              {t.dirty && <span className="size-1.5 shrink-0 rounded-full bg-amber-500" title="Uncommitted changes" />}
            </button>
            <button type="button" aria-label={`Close ${t.label}`} onClick={() => onClose([t.id])} className="-mr-1 rounded p-0.5 text-faint hover:bg-hover hover:text-ink"><X size={11} /></button>
          </div>
        );
      })}
      {children}
    </div>
  );
}

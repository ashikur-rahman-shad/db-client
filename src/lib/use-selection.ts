"use client";
import { useEffect, useMemo, useRef, useState } from "react";

type Keys = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean };

/** Escape clears a selection wherever focus is, unless a field, menu or dialog needs the key. */
export function useEscape(active: boolean, clear: () => void) {
  const latest = useRef(clear);
  latest.current = clear;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const busy = (e.target as HTMLElement).closest?.("input:not([type=checkbox]), textarea, select, [contenteditable=true]") || document.querySelector("dialog[open], [role=menu]");
      if (e.key === "Escape" && !busy) latest.current();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active]);
}

/** File-manager style selection over `ids` in display order. */
export function useSelection(ids: string[]) {
  const [raw, setRaw] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const selected = useMemo(() => new Set(ids.filter((i) => raw.has(i))), [ids, raw]);
  const clear = () => setRaw((s) => (s.size ? new Set() : s));
  useEscape(selected.size > 0, clear);
  const toggle = (id: string) => {
    const n = new Set(selected);
    if (!n.delete(id)) n.add(id);
    anchor.current = id;
    setRaw(n);
  };
  return {
    selected, clear, toggle,
    all: () => setRaw(new Set(ids)),
    /** Selects these, including ones about to appear. */
    set: (next: string[]) => setRaw(new Set(next)),
    /** Handles Ctrl/Cmd and Shift clicks. False means a plain click, which clears the selection. */
    click(id: string, e: Keys): boolean {
      const from = ids.indexOf(anchor.current ?? ""), to = ids.indexOf(id);
      if (e.shiftKey && from >= 0) {
        const range = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
        setRaw(new Set(e.metaKey || e.ctrlKey ? [...selected, ...range] : range));
        return true;
      }
      if (e.shiftKey || e.metaKey || e.ctrlKey) { toggle(id); return true; }
      anchor.current = id;
      clear();
      return false;
    },
    /** What a right-click acts on: the whole selection if `id` is in it, else just `id`. */
    context(id: string): string[] {
      if (selected.has(id)) return [...selected];
      anchor.current = id;
      setRaw(new Set([id]));
      return [id];
    },
  };
}

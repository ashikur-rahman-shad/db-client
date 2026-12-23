"use client";
import { Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "../atoms/IconButton";

export interface MenuItem { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }

export function Menu({ label, items, className }: { label: string; items: MenuItem[]; className?: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const close = (e: Event) => { if (!list.current?.contains(e.target as Node)) setAt(null); };
    addEventListener("mousedown", close);
    addEventListener("scroll", close, true);
    return () => { removeEventListener("mousedown", close); removeEventListener("scroll", close, true); };
  }, [at]);
  return (
    <>
      <IconButton label={label} aria-haspopup="menu" aria-expanded={!!at} className={className} onClick={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        setAt(at ? null : { x: Math.min(r.left, innerWidth - 190), y: Math.min(r.bottom + 2, innerHeight - items.length * 28 - 16) });
      }}><Ellipsis size={14} /></IconButton>
      {at && (
        <div ref={list} role="menu" style={{ left: at.x, top: at.y }} className="fixed z-50 w-44 rounded-md border border-line bg-raised py-1 shadow-lg"
          onKeyDown={(e) => {
            if (e.key === "Escape") setAt(null);
            const next = e.key === "ArrowDown" ? "nextElementSibling" : e.key === "ArrowUp" ? "previousElementSibling" : null;
            if (next) { e.preventDefault(); (document.activeElement?.[next] as HTMLElement | null)?.focus(); }
          }}>
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" disabled={i.disabled} onClick={(e) => { e.stopPropagation(); setAt(null); i.onSelect(); }}
              className={`block w-full px-3 py-1 text-left hover:bg-hover disabled:opacity-40 ${i.danger ? "text-danger" : ""}`}>{i.label}</button>
          ))}
        </div>
      )}
    </>
  );
}

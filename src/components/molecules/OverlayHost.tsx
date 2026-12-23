"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { closeMenu, useOverlay } from "@/stores/overlay";
import { ConfirmDialog } from "./ConfirmDialog";

/** Draws the shared context menu and confirm dialog. Each page has one. */
export function OverlayHost() {
  const { menu, confirm } = useOverlay();
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!menu || !el) return;
    const back = document.activeElement as HTMLElement | null;
    el.style.left = `${Math.max(4, Math.min(menu.x, innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, innerHeight - el.offsetHeight - 4))}px`;
    el.focus();
    const away = (e: Event) => { if (!el.contains(e.target as Node)) closeMenu(); };
    addEventListener("mousedown", away);
    addEventListener("wheel", away, { passive: true });
    addEventListener("resize", closeMenu);
    addEventListener("blur", closeMenu);
    return () => {
      removeEventListener("mousedown", away); removeEventListener("wheel", away); removeEventListener("resize", closeMenu); removeEventListener("blur", closeMenu);
      // Give focus back unless the chosen entry already moved it.
      if (document.activeElement === document.body || el.contains(document.activeElement)) back?.focus({ preventScroll: true });
    };
  }, [menu]);
  useEffect(() => () => useOverlay.setState({ menu: null, confirm: null }), []);

  return (
    <>
      {menu && (
        <div ref={ref} role="menu" aria-label={menu.label} tabIndex={-1} onContextMenu={(e) => e.preventDefault()}
          className="fixed z-50 max-h-[calc(100dvh-8px)] min-w-44 max-w-80 overflow-y-auto rounded-md border border-line bg-raised py-1 shadow-lg outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeMenu(); }
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!step) return;
            e.preventDefault();
            const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
            const at = list.indexOf(document.activeElement as HTMLButtonElement);
            list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length]?.focus();
          }}>
          {menu.items.map((i, n) => i === "-" ? <div key={n} role="separator" className="my-1 border-t border-line" /> : (
            <button key={n} type="button" role="menuitem" disabled={i.disabled} onClick={() => { closeMenu(); i.onSelect(); }}
              className={`flex w-full items-center justify-between gap-4 px-3 py-1 text-left hover:bg-hover focus:bg-hover focus:outline-none disabled:opacity-40 ${i.danger ? "text-danger" : ""}`}>
              <span className="truncate">{i.label}</span>{i.hint && <span aria-hidden className="text-xs text-faint">{i.hint}</span>}
            </button>
          ))}
        </div>
      )}
      {confirm && <ConfirmDialog {...confirm} onClose={() => useOverlay.setState({ confirm: null })} />}
    </>
  );
}

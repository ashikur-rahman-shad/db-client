import { create } from "zustand";

export type MenuEntry = "-" | { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; hint?: string };
export interface Choice { label: string; detail: string; phrase?: string }
export interface Confirm {
  title: string;
  body?: React.ReactNode;
  action: string;
  /** Text the user must type before the action unlocks. */
  phrase?: string;
  /** Alternatives to pick from. A choice's phrase replaces `phrase`. */
  choices?: Choice[];
  /** Throw to show the message and keep the dialog open. */
  onConfirm: (choice: number) => unknown;
}
interface State {
  menu: { x: number; y: number; items: MenuEntry[]; label: string } | null;
  confirm: Confirm | null;
}
/** The one context menu and the one confirm dialog, drawn by OverlayHost. */
export const useOverlay = create<State>()(() => ({ menu: null, confirm: null }));

/** Drops leading, trailing and doubled separators left by conditional entries. */
export const tidy = (items: (MenuEntry | false | null | undefined)[]): MenuEntry[] =>
  items.filter((i): i is MenuEntry => !!i).filter((i, n, all) => i !== "-" || (n > 0 && n < all.length - 1 && all[n - 1] !== "-"))
    .filter((i, n, all) => i !== "-" || n < all.length - 1);

export function openMenu(x: number, y: number, label: string, items: (MenuEntry | false | null | undefined)[]) {
  const list = tidy(items);
  if (list.length) useOverlay.setState({ menu: { x, y, label, items: list } });
}
export const closeMenu = () => useOverlay.setState({ menu: null });
export const askConfirm = (confirm: Confirm) => useOverlay.setState({ confirm });

/** Shift + right-click, and right-click in text fields, keep the browser's own menu. */
export function onContext(e: React.MouseEvent, label: string, items: () => (MenuEntry | false | null | undefined)[]) {
  const field = (e.target as HTMLElement).closest("input:not([type=checkbox]), textarea, select, [contenteditable=true]");
  if (field || (e.shiftKey && e.button === 2)) return;
  e.preventDefault();
  e.stopPropagation();
  openMenu(e.clientX, e.clientY, label, items());
}

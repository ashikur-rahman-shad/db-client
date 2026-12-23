"use client";
import { Ellipsis } from "lucide-react";
import { openMenu, type MenuEntry } from "@/stores/overlay";
import { IconButton } from "../atoms/IconButton";

/** A "…" button showing the same entries as a right-click, for touch and keyboard. */
export const Menu = ({ label, items, className }: { label: string; items: () => (MenuEntry | false | null | undefined)[]; className?: string }) => (
  <IconButton label={label} aria-haspopup="menu" className={className} onClick={(e) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    openMenu(r.left, r.bottom + 2, label, items());
  }}><Ellipsis size={14} /></IconButton>
);

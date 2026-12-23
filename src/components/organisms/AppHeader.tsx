"use client";
import { Database, LogOut, ShieldUser } from "lucide-react";
import { api } from "@/lib/api";
import type { User } from "@/lib/types";
import { Button } from "../atoms/Button";

/** Plain links on purpose: a full page load lets the browser warn about uncommitted edits. */
export function AppHeader({ user }: { user: User }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <a href="/" className="flex items-center gap-2 text-sm font-semibold"><Database size={16} className="text-accent" aria-hidden /> DB Client</a>
      <div className="flex-1" />
      {user.isAdmin && <a href="/admin" className="inline-flex h-7 items-center gap-1.5 rounded px-2 text-soft hover:bg-hover hover:text-ink"><ShieldUser size={14} aria-hidden /> Admin</a>}
      <span className="max-w-48 truncate text-soft" title={user.email}>{user.name}</span>
      <Button variant="ghost" onClick={async () => { await api("/api/auth/logout", "POST").catch(() => {}); window.location.href = "/login"; }}>
        <LogOut size={14} aria-hidden /> Log out
      </Button>
    </header>
  );
}

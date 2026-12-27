"use client";
import { Database, LogOut, Settings, ShieldUser } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { User } from "@/lib/types";
import { followSettings, loadSettings } from "@/stores/settings";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { SettingsDialog } from "./SettingsDialog";

/** Plain links on purpose: a full page load lets the browser warn about uncommitted edits. */
export function AppHeader({ user, start, end }: { user: User; /** Beside the logo. */ start?: React.ReactNode; /** In the right corner. */ end?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { void loadSettings(user.id); return followSettings(user.id); }, [user.id]);
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <a href="/" className="flex items-center gap-2 text-sm font-semibold"><Database size={16} className="text-accent" aria-hidden /> DB Client</a>
      {start}
      <div className="flex-1" />
      {user.isAdmin && <a href="/admin" className="inline-flex h-7 items-center gap-1.5 rounded px-2 text-soft hover:bg-hover hover:text-ink"><ShieldUser size={14} aria-hidden /> Admin</a>}
      <IconButton label="Settings" className="size-7!" onClick={() => setOpen(true)}><Settings size={15} /></IconButton>
      <span className="max-w-48 truncate text-soft" title={user.email}>{user.name}</span>
      <Button variant="ghost" onClick={async () => { await api("/api/auth/logout", "POST").catch(() => {}); window.location.href = "/login"; }}>
        <LogOut size={14} aria-hidden /> Log out
      </Button>
      {end}
      {open && <SettingsDialog onClose={() => setOpen(false)} />}
    </header>
  );
}

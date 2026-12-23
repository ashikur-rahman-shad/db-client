"use client";
import { useState } from "react";
import useSWR from "swr";
import { api, fetcher, message } from "@/lib/api";
import type { AdminUser, Group } from "@/lib/types";
import { Button } from "../atoms/Button";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { NameDialog, type NameDialogProps } from "../molecules/NameDialog";

export function AdminPanel({ meId }: { meId: number }) {
  const { data, error, mutate } = useSWR<{ users: AdminUser[]; groups: Group[] }>("/api/admin", fetcher);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Omit<NameDialogProps, "onClose"> | null>(null);
  const [note, setNote] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  if (error) return <Notice>{message(error)}</Notice>;
  if (!data) return <Spinner />;
  const { users, groups } = data;
  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); setNote(ok ? { tone: "ok", text: ok } : null); } catch (e) { setNote({ tone: "error", text: message(e) }); }
    await mutate();
  };

  return (
    <div className="space-y-8">
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <section>
        <h2 className="mb-2 text-sm font-semibold">Users ({users.length})</h2>
        <div className="overflow-x-auto rounded border border-line">
          <table className="w-full text-left">
            <thead className="bg-panel text-xs text-soft"><tr>{["Name", "Email", "Groups", "Admin", ""].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-line">
                  <td className="px-3 py-1.5">{u.name}{u.id === meId && <span className="text-faint"> (you)</span>}</td>
                  <td className="px-3 py-1.5">{u.email}</td>
                  <td className="px-3 py-1.5 text-soft">{groups.filter((g) => u.groupIds.includes(g.id)).map((g) => g.name).join(", ") || "None"}</td>
                  <td className="px-3 py-1.5"><input type="checkbox" aria-label={`${u.name} is admin`} checked={u.isAdmin} disabled={u.id === meId || u.isSuperadmin}
                    onChange={(e) => act(() => api(`/api/admin/users/${u.id}`, "PATCH", { isAdmin: e.target.checked }))} /></td>
                  <td className="px-3 py-1.5 text-right">{u.isSuperadmin ? <span className="text-soft">Superadmin, set in .env</span> : <Button onClick={() => setDialog({
                    title: `Reset password for ${u.name}`, label: "New password", action: "Reset password", type: "password", minLength: 8,
                    hint: "At least 8 characters. They will be logged out everywhere.",
                    onSubmit: async (password) => { await api(`/api/admin/users/${u.id}`, "PATCH", { password }); setNote({ tone: "ok", text: `Password reset for ${u.name}.` }); },
                  })}>Reset password</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Groups ({groups.length})</h2>
          <Button onClick={() => setDialog({ title: "New group", label: "Group name", action: "Create group", onSubmit: async (name) => { const r = await api<{ id: number }>("/api/admin/groups", "POST", { name }); setGroupId(r.id); await mutate(); } })}>New group</Button>
        </div>
        {!group ? <p className="rounded border border-dashed border-line p-6 text-center text-soft">No groups yet. Create one to share connections with several people at once.</p> : (
          <div className="grid rounded border border-line md:grid-cols-[14rem_1fr]">
            <ul className="border-line p-1 md:border-r">
              {groups.map((g) => (
                <li key={g.id}><button type="button" aria-current={g === group} onClick={() => setGroupId(g.id)} className={`flex w-full justify-between rounded px-2 py-1 text-left ${g === group ? "bg-accent-soft font-medium" : "hover:bg-hover"}`}>
                  <span className="truncate">{g.name}</span><span className="text-soft">{g.memberIds.length}</span>
                </button></li>
              ))}
            </ul>
            <div className="p-3">
              <div className="mb-2 flex items-center gap-2">
                <h3 className="flex-1 truncate font-semibold">{group.name}</h3>
                <Button onClick={() => setDialog({ title: "Rename group", label: "Group name", action: "Rename", initial: group.name, onSubmit: async (name) => { await api(`/api/admin/groups/${group.id}`, "PATCH", { name }); await mutate(); } })}>Rename</Button>
                <Button variant="danger" onClick={() => confirm(`Delete the group "${group.name}"? Members lose access to connections shared with it.`) && act(() => api(`/api/admin/groups/${group.id}`, "DELETE"))}>Delete</Button>
              </div>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {users.map((u) => (
                  <label key={u.id} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-hover">
                    <input type="checkbox" checked={group.memberIds.includes(u.id)} onChange={(e) => act(() => api(`/api/admin/groups/${group.id}`, "PATCH", { userId: u.id, member: e.target.checked }))} />
                    <span className="truncate">{u.name} <span className="text-soft">{u.email}</span></span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
      {dialog && <NameDialog {...dialog} onClose={() => { setDialog(null); void mutate(); }} />}
    </div>
  );
}

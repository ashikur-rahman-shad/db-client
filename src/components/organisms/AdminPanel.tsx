"use client";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { api, fetcher, message } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import type { AdminUser, Group } from "@/lib/types";
import { useSelection } from "@/lib/use-selection";
import { askConfirm, onContext } from "@/stores/overlay";
import { Button } from "../atoms/Button";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { NameDialog, type NameDialogProps } from "../molecules/NameDialog";

export function AdminPanel({ meId }: { meId: number }) {
  const { data, error, mutate } = useSWR<{ users: AdminUser[]; groups: Group[] }>("/api/admin", fetcher);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Omit<NameDialogProps, "onClose"> | null>(null);
  const [note, setNote] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  const people = useSelection(useMemo(() => data?.users.map((u) => String(u.id)) ?? [], [data]));
  const teams = useSelection(useMemo(() => data?.groups.map((g) => String(g.id)) ?? [], [data]));

  if (error) return <Notice>{message(error)}</Notice>;
  if (!data) return <Spinner />;
  const { users, groups } = data;
  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); setNote(ok ? { tone: "ok", text: ok } : null); } catch (e) { setNote({ tone: "error", text: message(e) }); }
    await mutate();
  };

  const askReset = (u: AdminUser) => setDialog({
    title: `Reset password for ${u.name}`, label: "New password", action: "Reset password", type: "password", minLength: 8,
    hint: "At least 8 characters. They will be logged out everywhere.",
    onSubmit: async (password) => { await api(`/api/admin/users/${u.id}`, "PATCH", { password }); setNote({ tone: "ok", text: `Password reset for ${u.name}.` }); },
  });
  const askRename = (g: Group) => setDialog({ title: "Rename group", label: "Group name", action: "Rename", initial: g.name, onSubmit: async (name) => { await api(`/api/admin/groups/${g.id}`, "PATCH", { name }); await mutate(); } });
  const askDelete = (list: Group[]) => askConfirm({
    title: list.length === 1 ? `Delete group "${list[0].name}"?` : `Delete ${list.length} groups?`, action: "Delete", phrase: list.length === 1 ? `delete ${list[0].name.trim()}` : `delete ${list.length} groups`,
    body: `${list.map((g) => g.name).join(", ")}\nMembers lose access to connections shared with ${list.length === 1 ? "this group" : "these groups"}.`,
    onConfirm: async () => { try { for (const g of list) await api(`/api/admin/groups/${g.id}`, "DELETE"); } finally { await mutate(); } },
  });
  const each = (list: AdminUser[], url: (u: AdminUser) => string, body: (u: AdminUser) => object) => act(async () => { for (const u of list) await api(url(u), "PATCH", body(u)); });
  const userMenu = (id: string) => {
    const ids = people.context(id), list = users.filter((u) => ids.includes(String(u.id))), one = list.length === 1, n = one ? "" : ` (${list.length} users)`;
    const editable = list.filter((u) => u.id !== meId && !u.isSuperadmin);
    return [
      one && !list[0].isSuperadmin && { label: "Reset password", onSelect: () => askReset(list[0]) }, { label: one ? "Copy email" : "Copy emails", onSelect: () => copyText(list.map((u) => u.email).join("\n")) }, "-" as const,
      editable.some((u) => !u.isAdmin) && { label: `Make admin${n}`, onSelect: () => each(editable, (u) => `/api/admin/users/${u.id}`, () => ({ isAdmin: true })) },
      editable.some((u) => u.isAdmin) && { label: `Remove admin${n}`, onSelect: () => each(editable, (u) => `/api/admin/users/${u.id}`, () => ({ isAdmin: false })) }, "-" as const,
      ...groups.flatMap((g) => {
        const missing = list.filter((u) => !g.memberIds.includes(u.id)), member = !!missing.length;
        return [{ label: `${member ? "Add to" : "Remove from"} ${g.name}`, onSelect: () => each(member ? missing : list, () => `/api/admin/groups/${g.id}`, (u) => ({ userId: u.id, member })) }];
      }),
    ];
  };
  const groupMenu = (id: string) => {
    const ids = teams.context(id), list = groups.filter((g) => ids.includes(String(g.id)));
    return [list.length === 1 && { label: "Rename", onSelect: () => askRename(list[0]) }, { label: list.length === 1 ? "Delete…" : `Delete ${list.length} groups…`, danger: true, onSelect: () => askDelete(list) }];
  };

  return (
    <div className="space-y-8">
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <section>
        <h2 className="mb-2 text-sm font-semibold">Users ({users.length})</h2>
        <div className="overflow-x-auto rounded border border-line">
          <table className="w-full text-left">
            <thead className="bg-panel text-xs text-soft"><tr><th className="w-8 pl-3"><input type="checkbox" aria-label="Select all users" checked={people.selected.size === users.length} onChange={(e) => (e.target.checked ? people.all() : people.clear())} /></th>{["Name", "Email", "Groups", "Admin", ""].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} onContextMenu={(e) => onContext(e, u.name, () => userMenu(String(u.id)))} className={`border-t border-line ${people.selected.has(String(u.id)) ? "bg-accent-soft" : ""}`}>
                  <td className="pl-3"><input type="checkbox" aria-label={`Select ${u.name}`} checked={people.selected.has(String(u.id))} onChange={() => people.toggle(String(u.id))} /></td>
                  <td className="px-3 py-1.5">{u.name}{u.id === meId && <span className="text-faint"> (you)</span>}</td>
                  <td className="px-3 py-1.5">{u.email}</td>
                  <td className="px-3 py-1.5 text-soft">{groups.filter((g) => u.groupIds.includes(g.id)).map((g) => g.name).join(", ") || "None"}</td>
                  <td className="px-3 py-1.5"><input type="checkbox" aria-label={`${u.name} is admin`} checked={u.isAdmin} disabled={u.id === meId || u.isSuperadmin}
                    onChange={(e) => act(() => api(`/api/admin/users/${u.id}`, "PATCH", { isAdmin: e.target.checked }))} /></td>
                  <td className="px-3 py-1.5 text-right">{u.isSuperadmin ? <span className="text-soft">Superadmin, set in .env</span> : <Button onClick={() => askReset(u)}>Reset password</Button>}</td>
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
                <li key={g.id}><button type="button" aria-current={g === group} onClick={(e) => { if (!teams.click(String(g.id), e)) setGroupId(g.id); }} onContextMenu={(e) => onContext(e, g.name, () => groupMenu(String(g.id)))} className={`flex w-full justify-between rounded px-2 py-1 text-left ${teams.selected.has(String(g.id)) ? "bg-accent-soft outline-1 -outline-offset-1 outline-accent/60" : g === group ? "bg-accent-soft font-medium" : "hover:bg-hover"}`}>
                  <span className="truncate">{g.name}</span><span className="text-soft">{g.memberIds.length}</span>
                </button></li>
              ))}
            </ul>
            <div className="p-3">
              <div className="mb-2 flex items-center gap-2">
                <h3 className="flex-1 truncate font-semibold">{group.name}</h3>
                <Button onClick={() => askRename(group)}>Rename</Button>
                <Button variant="danger" onClick={() => askDelete([group])}>Delete</Button>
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

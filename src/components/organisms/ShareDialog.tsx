"use client";
import { X } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { api, fetcher, message } from "@/lib/api";
import type { ConnectionSummary, Share } from "@/lib/types";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { Select } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { Modal } from "../molecules/Modal";

type Named = { id: number; label: string };

export function ShareDialog({ connection, onClose }: { connection: ConnectionSummary; onClose: () => void }) {
  const url = `/api/connections/${connection.id}/shares`;
  const { data: shares, mutate } = useSWR<Share[]>(url, fetcher);
  const { data: people } = useSWR<{ users: Named[]; groups: Named[] }>("/api/directory", fetcher);
  const [target, setTarget] = useState("");
  const [perm, setPerm] = useState({ write: false, update: false });
  const [error, setError] = useState("");

  const act = async (fn: () => Promise<Share[]>) => {
    try { await mutate(await fn(), { revalidate: false }); setError(""); return true; } catch (e) { setError(message(e)); return false; }
  };
  const save = (who: object, p: { write: boolean; update: boolean }) => act(() => api<Share[]>(url, "PUT", { ...who, ...p }));
  const users = people?.users.filter((u) => !shares?.some((s) => s.userId === u.id)) ?? [];
  const groups = people?.groups.filter((g) => !shares?.some((s) => s.groupId === g.id)) ?? [];

  const checks = (p: { write: boolean; update: boolean }, on: (p: { write: boolean; update: boolean }) => void, who: string) => (
    <span className="flex shrink-0 gap-3">
      <label className="flex items-center gap-1 text-soft"><input type="checkbox" checked disabled aria-label={`${who}: read`} /> Read</label>
      {(["write", "update"] as const).map((k) => (
        <label key={k} className="flex items-center gap-1"><input type="checkbox" aria-label={`${who}: ${k}`} checked={p[k]} onChange={(e) => on({ ...p, [k]: e.target.checked })} /> {k === "write" ? "Write" : "Update"}</label>
      ))}
    </span>
  );
  return (
    <Modal title={`Share "${connection.name}"`} onClose={onClose}>
      <div className="space-y-4">
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          const [kind, id] = target.split(":");
          if (await save({ [kind]: Number(id) }, perm)) { setTarget(""); setPerm({ write: false, update: false }); }
        }}>
          <Select aria-label="User or group" required value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose a user or group</option>
            {groups.length > 0 && <optgroup label="Groups">{groups.map((g) => <option key={g.id} value={`groupId:${g.id}`}>{g.label}</option>)}</optgroup>}
            {users.length > 0 && <optgroup label="Users">{users.map((u) => <option key={u.id} value={`userId:${u.id}`}>{u.label}</option>)}</optgroup>}
          </Select>
          <div className="flex items-center justify-between">{checks(perm, setPerm, "New share")}<Button type="submit" variant="primary" disabled={!target}>Share</Button></div>
        </form>
        <p className="text-xs text-soft">Write adds and deletes rows. Update changes existing rows. Both together also allow any SQL, such as creating tables. Passwords are never shown to others.</p>
        {error && <Notice>{error}</Notice>}
        {!shares ? <Spinner /> : !shares.length ? <p className="text-soft">Not shared with anyone yet.</p> : (
          <ul className="divide-y divide-line border-y border-line">
            {shares.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate" title={s.label}>{s.label}{s.groupId && <span className="text-soft"> · group</span>}</span>
                {checks(s, (p) => save(s.userId ? { userId: s.userId } : { groupId: s.groupId }, p), s.label)}
                <IconButton label={`Stop sharing with ${s.label}`} onClick={() => act(() => api<Share[]>(`${url}?share=${s.id}`, "DELETE"))}><X size={14} /></IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

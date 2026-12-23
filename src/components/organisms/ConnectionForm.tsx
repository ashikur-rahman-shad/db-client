"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ApiError, api, message } from "@/lib/api";
import { DB_TYPES, DB_TYPE_KEYS } from "@/lib/db-types";
import type { ConnectionDetails, DbType, SchemaInfo } from "@/lib/types";
import { Button } from "../atoms/Button";
import { Input, Select } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { Field } from "../molecules/Field";

const BLANK = { type: "postgres" as DbType, name: "", host: "", port: "5432", username: "", password: "", database: "", oracleMode: "service", ssl: "off", cacheEnabled: true };

export function ConnectionForm({ initial, folderId }: { initial?: ConnectionDetails; folderId?: number }) {
  const [form, setForm] = useState(initial ? { ...BLANK, ...initial, port: String(initial.port), password: "" } : BLANK);
  const [schemas, setSchemas] = useState<SchemaInfo[] | null>(null);
  const [selected, setSelected] = useState<string[]>(initial?.schemas ?? []);
  const [denied, setDenied] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [error, setError] = useState("");
  const tested = useRef("");

  const info = DB_TYPES[form.type];
  const credentials = JSON.stringify([form.type, form.host, form.port, form.username, form.password, form.database, form.oracleMode, form.ssl]);
  const latest = useRef(credentials);
  latest.current = credentials;
  const complete = !!(form.host && form.port && form.username && (form.password || initial) && (!info.databaseRequired || form.database));

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setCredential = (patch: Partial<typeof form>) => { set(patch); setSchemas(null); setError(""); setDenied([]); };

  async function test() {
    tested.current = credentials;
    setBusy("test"); setError(""); setDenied([]);
    try {
      const r = await api<{ schemas: SchemaInfo[] }>("/api/connections/test", "POST", { ...form, id: initial?.id });
      if (latest.current !== credentials) return; // edited while testing
      setSchemas(r.schemas);
      const names = r.schemas.map((s) => s.name);
      setSelected((old) => {
        const keep = old.filter((s) => names.includes(s));
        return keep.length ? keep : r.schemas.filter((s) => s.isDefault).map((s) => s.name);
      });
    } catch (e) {
      if (latest.current === credentials) { setSchemas(null); setError(message(e)); }
    } finally { setBusy(null); }
  }

  async function save() {
    setBusy("save"); setError(""); setDenied([]);
    try {
      const data = { ...form, schemas: selected, folderId };
      await (initial ? api(`/api/connections/${initial.id}`, "PUT", data) : api("/api/connections", "POST", data));
      window.location.href = "/"; // full load: cached lists and rows may belong to the old details
    } catch (e) {
      setError(message(e));
      if (e instanceof ApiError && Array.isArray(e.extra.denied)) setDenied(e.extra.denied as string[]);
      setBusy(null);
    }
  }

  const shown = schemas?.filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (schemas) void save(); else void test(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Database type">
          <Select value={form.type} onChange={(e) => {
            const type = e.target.value as DbType;
            setCredential({ type, port: form.port === String(info.port) || !form.port ? String(DB_TYPES[type].port) : form.port });
            setSelected([]);
          }}>{DB_TYPE_KEYS.map((t) => <option key={t} value={t}>{DB_TYPES[t].label}</option>)}</Select>
        </Field>
        <Field label="Name"><Input required maxLength={100} placeholder="Billing, staging" value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      </div>

      {/* Tests once focus leaves the whole block, not per field: half-typed logins can lock accounts. */}
      <fieldset className="grid gap-3 sm:grid-cols-6" onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && complete && !busy && tested.current !== credentials) void test();
      }}>
        <div className="sm:col-span-4"><Field label="Host"><Input required placeholder="db.example.com" autoComplete="off" value={form.host} onChange={(e) => setCredential({ host: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Port"><Input required inputMode="numeric" pattern="\d+" value={form.port} onChange={(e) => setCredential({ port: e.target.value })} /></Field></div>
        {form.type === "oracle" && (
          <div className="sm:col-span-2"><Field label="Connect with"><Select value={form.oracleMode} onChange={(e) => setCredential({ oracleMode: e.target.value })}><option value="service">Service name</option><option value="sid">SID</option></Select></Field></div>
        )}
        <div className={form.type === "oracle" ? "sm:col-span-4" : "sm:col-span-4"}>
          <Field label={form.type === "oracle" && form.oracleMode === "sid" ? "SID" : info.databaseLabel}>
            <Input required={info.databaseRequired} placeholder={form.oracleMode === "sid" && form.type === "oracle" ? "ORCL" : info.databaseHint} autoComplete="off" value={form.database} onChange={(e) => setCredential({ database: e.target.value })} />
          </Field>
        </div>
        {form.type !== "oracle" && (
          <div className="sm:col-span-2"><Field label="SSL"><Select value={form.ssl} onChange={(e) => setCredential({ ssl: e.target.value })}><option value="off">Off</option><option value="on">On</option><option value="verify">On, verify certificate</option></Select></Field></div>
        )}
        <div className="sm:col-span-3"><Field label="User"><Input required autoComplete="off" value={form.username} onChange={(e) => setCredential({ username: e.target.value })} /></Field></div>
        <div className="sm:col-span-3"><Field label="Password"><Input type="password" autoComplete="new-password" placeholder={initial ? "Unchanged" : ""} value={form.password} onChange={(e) => setCredential({ password: e.target.value })} /></Field></div>
      </fieldset>

      <section aria-live="polite" className="rounded border border-line">
        <div className="flex items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
          <h2 className="flex-1 font-semibold first-letter:uppercase">{info.schemaWord}{schemas && ` (${selected.length} of ${schemas.length} selected)`}</h2>
          <Button onClick={test} disabled={!!busy || !form.host || !form.username}>{schemas ? "Test again" : "Test connection"}</Button>
        </div>
        <div className="p-3">
          {busy === "test" ? <Spinner label="Connecting" /> : !shown ? <p className="text-soft">Fill in the details above. The connection is tested and the {info.schemaWord} you can access appear here.</p>
            : !schemas!.length ? <p className="text-soft">Connected, but this account cannot access any {info.schemaWord}.</p> : (
            <div className="space-y-2">
              {schemas!.length > 10 && <Input type="search" aria-label={`Search ${info.schemaWord}`} placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} />}
              <div className="grid max-h-60 gap-x-4 overflow-y-auto sm:grid-cols-2">
                {shown.map((s) => (
                  <label key={s.name} className={`flex items-center gap-2 rounded px-1 py-1 hover:bg-hover ${denied.includes(s.name) ? "text-danger" : ""}`}>
                    <input type="checkbox" checked={selected.includes(s.name)} onChange={(e) => setSelected((x) => (e.target.checked ? [...x, s.name] : x.filter((n) => n !== s.name)))} />
                    <span className="truncate">{s.name}</span>{s.isDefault && <span className="text-xs text-soft">default</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={form.cacheEnabled} onChange={(e) => set({ cacheEnabled: e.target.checked })} />
        <span><span className="font-medium">Cache table names, row counts and structure</span><span className="block text-soft">Opens faster. Use the refresh buttons to update. When off, these are read from the database every time.</span></span>
      </label>

      {error && <Notice>{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Link href="/" className="inline-flex h-7 items-center rounded border border-line px-2.5 font-medium hover:bg-hover">Cancel</Link>
        <Button type="submit" variant="primary" disabled={!!busy || !schemas || !selected.length}>{busy === "save" ? "Checking access…" : "Done"}</Button>
      </div>
    </form>
  );
}

"use client";
import clsx from "clsx";
import { CircleAlert, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { ApiError, api, fetcher, message, paths } from "@/lib/api";
import type { Access, Cached, DbType, QueryResult, TableInfo } from "@/lib/types";
import { askConfirm } from "@/stores/overlay";
import { useWorkspace } from "@/stores/workspace";
import { Button } from "../atoms/Button";
import { Notice } from "../atoms/Notice";
import { Spinner } from "../atoms/Spinner";
import { ResultTable } from "../molecules/ResultTable";

const SqlEditor = dynamic(() => import("../molecules/SqlEditor"), { ssr: false, loading: () => <div className="p-3"><Spinner /></div> });

export function QueryView({ tabId, connectionId, schema, type, access, sql }: { tabId: string; connectionId: number; schema: string; type: DbType; access: Access; sql: string }) {
  const setSql = useWorkspace((s) => s.setSql);
  const { mutate } = useSWRConfig();
  const { data: tables } = useSWR<Cached<TableInfo[]>>(paths.tables(connectionId, schema), fetcher, { revalidateOnFocus: false, dedupingInterval: 5000 });
  const [results, setResults] = useState<QueryResult[]>([]);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useRef<(() => void) | null>(null);
  const running = useRef(false);

  async function execute(text: string, confirmed = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError("");
    try {
      const r = await api<{ results: QueryResult[]; metadataChanged: boolean }>(`/api/connections/${connectionId}/query`, "POST", { schema, sql: text, confirmed });
      setResults(r.results);
      setShown(r.results.length - 1);
      if (r.metadataChanged) void mutate((k) => typeof k === "string" && k.startsWith(`/api/connections/${connectionId}/tables`));
    } catch (e) {
      const dangers = e instanceof ApiError && (e.extra.dangers as { reason: string; sql: string }[] | undefined);
      if (dangers) {
        askConfirm({
          title: dangers.length === 1 ? "Run this statement?" : `Run ${dangers.length} risky statements?`, action: "Run", phrase: "run anyway",
          body: <>{dangers.map((d, i) => <div key={i}><p className="font-medium">{d.reason}</p><pre className="whitespace-pre-wrap rounded bg-panel p-2 font-mono text-xs">{d.sql}</pre></div>)}<p className="text-soft">This cannot be undone.</p></>,
          onConfirm: () => { void execute(text, true); },
        });
      } else { setResults([]); setError(message(e)); }
    }
    running.current = false;
    setBusy(false);
  }
  const result = results[shown];
  const limited = !access.write || !access.update;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-2">
        <Button variant="primary" disabled={busy} onClick={() => run.current?.()}><Play size={12} aria-hidden /> {busy ? "Running…" : "Run"}</Button>
        <span className="text-xs text-soft">⌘/Ctrl + Enter. Runs the selection, or everything.{limited && ` You can ${["read", access.write && "write", access.update && "update"].filter(Boolean).join(" and ")} here.`}</span>
      </div>
      <div className="h-2/5 min-h-24 shrink-0 resize-y overflow-hidden border-b border-line">
        <SqlEditor type={type} initial={sql} tables={tables?.data.map((t) => t.name) ?? []} onChange={(s) => setSql(tabId, s)} onRun={execute} runRef={run} />
      </div>
      {results.length > 1 && (
        <div role="tablist" aria-label="Results" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2 py-1">
          {results.map((r, i) => <button key={i} type="button" role="tab" aria-selected={i === shown} title={r.sql.slice(0, 300)} onClick={() => setShown(i)}
            className={clsx("inline-flex h-6 shrink-0 items-center gap-1 rounded px-2 text-xs", i === shown ? "bg-accent-soft font-medium" : "text-soft hover:bg-hover")}>{r.error && <CircleAlert size={12} className="text-danger" />}Result {i + 1}</button>)}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto" aria-live="polite">
        {error ? <Notice className="m-2">{error}</Notice> : result?.error ? <Notice className="m-2">{result.error}</Notice>
          : result?.columns.length ? <ResultTable key={shown + result.sql + result.ms} result={result} />
          : result ? <Notice tone="ok" className="m-2">Done.{result.affected !== null && ` ${result.affected.toLocaleString("en-US")} rows affected.`}</Notice>
          : <p className="p-3 text-soft">Results appear here.</p>}
      </div>
      {result && !result.error && !error && <p className="shrink-0 border-t border-line px-3 py-1 text-xs text-soft">{result.columns.length > 0 && `${result.rows.length.toLocaleString("en-US")} rows${result.truncated ? ", limited to the first 1,000" : ""} · `}{result.ms} ms</p>}
    </div>
  );
}

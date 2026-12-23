"use client";
import { useState } from "react";
import { message } from "@/lib/api";
import type { Confirm } from "@/stores/overlay";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Modal } from "./Modal";

export function ConfirmDialog({ title, body, action, phrase, choices, onConfirm, onClose }: Confirm & { onClose: () => void }) {
  const [choice, setChoice] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needed = choices ? choices[choice].phrase : phrase;
  const ready = !busy && (!needed || typed.trim() === needed);
  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true); setError("");
        try { await onConfirm(choice); onClose(); } catch (err) { setError(message(err)); setBusy(false); }
      }}>
        {body && <div className="max-h-60 space-y-2 overflow-y-auto whitespace-pre-line break-words">{body}</div>}
        {choices && (
          <fieldset className="space-y-1.5">
            {choices.map((c, i) => (
              <label key={c.label} className={`flex cursor-pointer items-start gap-2 rounded border p-2 ${i === choice ? "border-accent bg-accent-soft" : "border-line hover:bg-hover"}`}>
                <input type="radio" name="choice" className="mt-0.5 accent-accent" checked={i === choice} onChange={() => { setChoice(i); setTyped(""); }} />
                <span><span className="font-medium">{c.label}</span><span className="block text-soft">{c.detail}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        {needed && (
          <label className="block space-y-1">
            <span>Type <strong className="select-all rounded bg-panel px-1 font-mono">{needed}</strong> to confirm</span>
            <Input key={needed} autoFocus autoComplete="off" spellCheck={false} aria-label="Confirmation text" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
        {error && <Notice>{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button autoFocus={!needed} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={!ready}>{busy ? "Working…" : action}</Button>
        </div>
      </form>
    </Modal>
  );
}

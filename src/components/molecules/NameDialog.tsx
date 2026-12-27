"use client";
import { useState } from "react";
import { message } from "@/lib/api";
import { MAX_DESCRIPTION } from "@/lib/types";
import { Button } from "../atoms/Button";
import { Input, Textarea } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Field } from "./Field";
import { Modal } from "./Modal";

export interface NameDialogProps {
  title: string; label: string; action: string; initial?: string; type?: string; minLength?: number; hint?: string;
  /** Set, even to "", to also ask for a description. */
  description?: string; descriptionHint?: string;
  onSubmit: (value: string, description: string) => Promise<unknown>; onClose: () => void;
}
/** One text field, optionally a description, one action. */
export function NameDialog({ title, label, action, initial = "", type = "text", minLength, hint, description, descriptionHint, onSubmit, onClose }: NameDialogProps) {
  const [value, setValue] = useState(initial);
  const [about, setAbout] = useState(description ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try { await onSubmit(value, about); onClose(); } catch (err) { setError(message(err)); setBusy(false); }
      }}>
        <Field label={label} hint={hint}>
          <Input autoFocus required type={type} minLength={minLength} autoComplete={type === "password" ? "new-password" : "off"} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        {description !== undefined && (
          <Field label="Description (optional)" hint={descriptionHint}><Textarea maxLength={MAX_DESCRIPTION} value={about} onChange={(e) => setAbout(e.target.value)} /></Field>
        )}
        {error && <Notice>{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{action}</Button>
        </div>
      </form>
    </Modal>
  );
}

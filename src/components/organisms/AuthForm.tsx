"use client";
import Link from "next/link";
import { useState } from "react";
import { api, message } from "@/lib/api";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { Notice } from "../atoms/Notice";
import { Field } from "../molecules/Field";

export function AuthForm({ mode, firstUser = false }: { mode: "login" | "register"; firstUser?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const register = mode === "register";
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError("");
      try {
        await api(`/api/auth/${mode}`, "POST", Object.fromEntries(new FormData(e.currentTarget)));
        window.location.href = "/";
      } catch (err) { setError(message(err)); setBusy(false); }
    }}>
      <h1 className="text-lg font-semibold">{register ? "Create an account" : "Log in"}</h1>
      {register && firstUser && <Notice tone="info">This is the first account, so it will be the admin.</Notice>}
      {register && <Field label="Name"><Input name="name" required maxLength={100} autoComplete="name" autoFocus /></Field>}
      <Field label="Email"><Input name="email" type="email" required autoComplete="email" autoFocus={!register} /></Field>
      <Field label="Password" hint={register ? "At least 8 characters" : undefined}>
        <Input name="password" type="password" required minLength={register ? 8 : undefined} autoComplete={register ? "new-password" : "current-password"} />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="primary" className="h-8 w-full" disabled={busy}>{register ? "Create account" : "Log in"}</Button>
      <p className="text-soft">
        {register ? "Already have an account? " : "No account yet? "}
        <Link className="font-medium text-accent underline" href={register ? "/login" : "/register"}>{register ? "Log in" : "Register"}</Link>
      </p>
    </form>
  );
}

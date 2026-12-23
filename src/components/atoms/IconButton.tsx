import clsx from "clsx";
import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { label: string };

export function IconButton({ label, className, type = "button", ...p }: Props) {
  return <button type={type} aria-label={label} title={label} {...p} className={clsx("inline-flex size-6 shrink-0 items-center justify-center rounded text-soft hover:bg-hover hover:text-ink disabled:opacity-40", className)} />;
}

import clsx from "clsx";
import type { ButtonHTMLAttributes } from "react";

const VARIANTS = {
  primary: "bg-accent text-accent-ink hover:brightness-110",
  secondary: "border border-line bg-raised hover:bg-hover",
  ghost: "text-soft hover:bg-hover hover:text-ink",
  danger: "border border-danger/50 text-danger hover:bg-danger/10",
};
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS };

export function Button({ variant = "secondary", className, type = "button", ...p }: Props) {
  return <button type={type} {...p} className={clsx("inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded px-2.5 font-medium disabled:opacity-50", VARIANTS[variant], className)} />;
}

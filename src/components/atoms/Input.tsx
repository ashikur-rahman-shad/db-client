import clsx from "clsx";
import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";

const base = "h-8 w-full min-w-0 rounded border border-line bg-bg px-2 text-ink placeholder:text-faint disabled:opacity-60";

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(base, className)} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={clsx(base, "pr-1", className)} />;

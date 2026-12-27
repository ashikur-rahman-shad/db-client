import clsx from "clsx";
import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const field = "w-full min-w-0 rounded border border-line bg-bg px-2 text-ink placeholder:text-faint disabled:opacity-60";
const base = `h-8 ${field}`;

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(base, className)} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={clsx(base, "pr-1", className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={2} {...p} className={clsx(field, "block resize-y py-1.5", className)} />;

import clsx from "clsx";

export function Notice({ tone = "error", children, className }: { tone?: "error" | "ok" | "info"; children: React.ReactNode; className?: string }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={clsx("whitespace-pre-wrap break-words rounded border px-3 py-2", className,
      tone === "error" ? "border-danger/40 bg-danger/10 text-danger" : tone === "ok" ? "border-accent/40 bg-accent-soft" : "border-line bg-panel text-soft")}>
      {children}
    </div>
  );
}

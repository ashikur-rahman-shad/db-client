import { Database } from "lucide-react";

export function AuthTemplate({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-panel p-4">
      <div className="w-full max-w-sm">
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><Database size={16} className="text-accent" aria-hidden /> DB Client</p>
        <div className="rounded-lg border border-line bg-raised p-6">{children}</div>
      </div>
    </main>
  );
}

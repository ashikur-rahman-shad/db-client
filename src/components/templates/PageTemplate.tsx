import Link from "next/link";
import type { User } from "@/lib/types";
import { OverlayHost } from "../molecules/OverlayHost";
import { AppHeader } from "../organisms/AppHeader";

export function PageTemplate({ user, title, wide, children }: { user: User; title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader user={user} />
      <main className={`mx-auto w-full flex-1 p-6 ${wide ? "max-w-5xl" : "max-w-2xl"}`}>
        <Link href="/" className="text-soft hover:text-ink">← Back to connections</Link>
        <h1 className="mb-5 mt-1 text-lg font-semibold">{title}</h1>
        {children}
      </main>
      <OverlayHost />
    </div>
  );
}

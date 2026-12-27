import type { Metadata } from "next";
import { InlineScript } from "@/components/atoms/InlineScript";
import { THEME_SCRIPT } from "@/lib/themes";
import "./globals.css";

export const metadata: Metadata = { title: "DB Client", description: "Lightweight database client" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script adds data-theme before React starts.
    <html lang="en" suppressHydrationWarning><head><InlineScript html={THEME_SCRIPT} /></head><body>{children}</body></html>
  );
}

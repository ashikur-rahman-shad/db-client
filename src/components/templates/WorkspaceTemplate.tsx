"use client";
import { useState } from "react";
import { ResizeHandle } from "../atoms/ResizeHandle";
import { OverlayHost } from "../molecules/OverlayHost";

/** Header, connections on the left, tabs in the middle, tables on the right. */
export function WorkspaceTemplate({ header, left, right, children }: { header: React.ReactNode; left: React.ReactNode; right: React.ReactNode; children: React.ReactNode }) {
  const [l, setL] = useState(248);
  const [r, setR] = useState(256);
  return (
    <div className="flex h-dvh flex-col">
      {header}
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Connections" style={{ width: l }} className="shrink-0 overflow-hidden border-r border-line bg-panel">{left}</aside>
        <ResizeHandle label="Resize connections" side="left" width={l} onWidth={setL} />
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
        {right && (
          <>
            <ResizeHandle label="Resize tables" side="right" width={r} onWidth={setR} />
            <aside aria-label="Tables" style={{ width: r }} className="shrink-0 overflow-hidden border-l border-line bg-panel">{right}</aside>
          </>
        )}
      </div>
      <OverlayHost />
    </div>
  );
}

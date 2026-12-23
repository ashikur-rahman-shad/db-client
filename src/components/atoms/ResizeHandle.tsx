"use client";
/** Drag, or focus and use the arrow keys, to resize the panel next to it. */
export function ResizeHandle({ label, width, onWidth, side }: { label: string; width: number; onWidth: (w: number) => void; side: "left" | "right" }) {
  const sign = side === "left" ? 1 : -1;
  const set = (w: number) => onWidth(Math.min(560, Math.max(160, w)));
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={width} aria-valuemin={160} aria-valuemax={560} tabIndex={0}
      className="z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize hover:bg-accent/40"
      onKeyDown={(e) => { if (e.key === "ArrowLeft") set(width - 16 * sign); if (e.key === "ArrowRight") set(width + 16 * sign); }}
      onPointerDown={(e) => {
        e.preventDefault();
        const x = e.clientX;
        const move = (m: PointerEvent) => set(width + (m.clientX - x) * sign);
        const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
        addEventListener("pointermove", move); addEventListener("pointerup", up);
      }} />
  );
}

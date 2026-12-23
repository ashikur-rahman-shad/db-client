"use client";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { IconButton } from "../atoms/IconButton";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onMouseDown={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-raised p-0 text-ink shadow-xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <IconButton label="Close" onClick={onClose}><X size={14} /></IconButton>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

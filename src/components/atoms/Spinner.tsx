import { LoaderCircle } from "lucide-react";

export const Spinner = ({ label = "Loading" }: { label?: string }) => (
  <span role="status" className="inline-flex items-center gap-2 text-soft">
    <LoaderCircle size={14} className="animate-spin" aria-hidden /> {label}
  </span>
);

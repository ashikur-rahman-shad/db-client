import type { Cell } from "@/lib/types";

const MAX = 300;
/** Long values are shortened on screen only; editing uses the full value. */
export const CellText = ({ value }: { value: Cell | undefined }) =>
  value === undefined ? <span className="italic text-faint">default</span>
    : value === null ? <span className="italic text-faint">NULL</span>
      : <>{value.length > MAX ? value.slice(0, MAX) + "…" : value}</>;

import { Input } from "./Input";

/** How many levels of table groups to show. 0 means all. */
export const LevelsInput = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => (
  <label className="flex items-center gap-1.5" title="How many levels of groups to show. 0 shows all."><span>Levels</span>
    <Input type="number" min={0} max={20} step={1} className="h-5! w-11! px-1! text-xs" value={value} onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Math.min(20, Math.max(0, Math.trunc(Number(e.target.value)) || 0)))} />
    {value === 0 && <span className="text-soft">all</span>}
  </label>
);

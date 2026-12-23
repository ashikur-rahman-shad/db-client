export const SelectionBar = ({ count, onClear }: { count: number; onClear: () => void }) => count < 2 ? null : (
  <div role="status" className="mx-1.5 mb-1 flex shrink-0 items-center justify-between rounded bg-accent-soft px-2 py-0.5 text-xs">
    <span>{count} selected. Right-click for actions.</span>
    <button type="button" onClick={onClear} className="font-medium text-accent underline">Clear</button>
  </div>
);

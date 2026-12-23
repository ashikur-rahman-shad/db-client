export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-soft">{hint}</span>}
    </label>
  );
}

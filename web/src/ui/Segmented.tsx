// A row of mutually exclusive buttons (Map 1 / Map 2, the track modes).
interface Props<T extends string> { label: string; items: { value: T; label: string }[]; value: T; onChange: (v: T) => void; small?: boolean }

export function Segmented<T extends string>({ label, items, value, onChange, small }: Props<T>) {
  return (
    <div className={`seg${small ? " small" : ""}`} role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.value} type="button" className={it.value === value ? "on" : ""} aria-pressed={it.value === value}
          onClick={() => onChange(it.value)}>{it.label}</button>))}
    </div>
  );
}

// "Only from": a searchable multi-select over the map's 96 instrument groups (35 groups + each drum piece), floating on
// the page so no card clips it. Empty selection = the whole map.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chevron } from "./Chevron";
import { placeFloating } from "./Dropdown";

interface Props { names: readonly string[]; value: readonly number[]; onChange: (groups: number[]) => void }

export const groupLabel = (names: readonly string[], g: number): string => (g >= 35 ? `drums: ${names[g]}` : names[g] ?? "");

function summary(names: readonly string[], value: readonly number[]): string {
  if (!value.length) return "All groups";
  const shown = value.slice(0, 2).map((g) => groupLabel(names, g)).join(", ");
  return value.length <= 2 ? shown : `${value.length} groups: ${shown}…`;
}

export function GroupPicker({ names, value, onChange }: Props) {
  const [open, setOpen] = useState(false), [q, setQ] = useState("");
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open && btn.current && pop.current) placeFloating(btn.current.getBoundingClientRect(), pop.current); }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.code === "Escape") setOpen(false); };
    addEventListener("pointerdown", close); addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", esc); };
  }, [open]);
  const sel = new Set(value), toggle = (g: number) => onChange(sel.has(g) ? value.filter((x) => x !== g) : [...value, g]);
  const shown = names.map((_, g) => g).filter((g) => groupLabel(names, g).toLowerCase().includes(q.toLowerCase()));
  return (
    <span className="gsel">
      <button ref={btn} type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><b>{summary(names, value)}</b><Chevron /></button>
      {open && createPortal(
        <div ref={pop} className="gpop">
          <input type="search" placeholder="Search groups" aria-label="Search instrument groups" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
          <ul role="listbox" aria-multiselectable="true">
            {shown.map((g) => (
              <li key={g} role="option" aria-selected={sel.has(g)} className={sel.has(g) ? "on" : ""} tabIndex={0} onClick={() => toggle(g)}
                onKeyDown={(e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); toggle(g); } }}>
                <span className="cb">{sel.has(g) ? "✓" : ""}</span>{groupLabel(names, g)}</li>))}
          </ul>
          <div className="foot"><span>{value.length || "No"} selected</span><button type="button" onClick={() => onChange([])}>Clear</button></div>
        </div>, document.body)}
    </span>
  );
}

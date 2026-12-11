// A styled listbox: a pill button and a menu that floats on the page (portal, fixed position) so no
// card clips it; opens below its button, or above when there is no room. Escape and a click outside close it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Chevron } from "./Chevron";

export interface DropdownItem<T extends string> { value: T; label: string; sub?: string; tail?: string; swatch?: ReactNode }

interface Props<T extends string> {
  label: string;           // accessible name
  lead?: string;           // muted text before the value ("Color")
  items: DropdownItem<T>[];
  value: T;
  onChange: (v: T) => void;
  align?: "left" | "right";
}

/** Place a page-level popover by its anchor: below if it fits, otherwise above; kept inside the window. */
export function placeFloating(anchor: DOMRect, pop: HTMLElement, align: "left" | "right" = "left"): void {
  const h = pop.offsetHeight, w = pop.offsetWidth;
  pop.style.top = `${innerHeight - anchor.bottom - 8 >= h ? anchor.bottom + 6 : Math.max(8, anchor.top - 6 - h)}px`;
  pop.style.left = `${Math.min(Math.max(8, align === "right" ? anchor.right - w : anchor.left), innerWidth - w - 8)}px`;
}

export function Dropdown<T extends string>({ label, lead, items, value, onChange, align = "left" }: Props<T>) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLUListElement>(null);
  const cur = items.find((i) => i.value === value) ?? items[0]!;
  useLayoutEffect(() => {
    if (!open || !btn.current || !menu.current) return;
    menu.current.style.minWidth = `${btn.current.offsetWidth}px`;
    placeFloating(btn.current.getBoundingClientRect(), menu.current, align);
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.code === "Escape") { setOpen(false); btn.current?.focus(); } };
    addEventListener("pointerdown", close); addEventListener("keydown", esc); addEventListener("resize", close);
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", esc); removeEventListener("resize", close); };
  }, [open]);
  return (
    <span className={`dd${open ? " open" : ""}`}>
      <button ref={btn} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {lead && <span className="k">{lead}</span>}{cur.label}{cur.tail && <span className="k">{cur.tail}</span>}<Chevron />
      </button>
      {open && createPortal(
        <ul ref={menu} className="menu open" role="listbox" aria-label={label}>
          {items.map((it) => (
            <li key={it.value} role="option" aria-selected={it.value === value} tabIndex={0}
              onClick={() => { onChange(it.value); setOpen(false); }}
              onKeyDown={(e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); onChange(it.value); setOpen(false); } }}>
              <span>{it.swatch}</span><span>{it.label}{it.sub && <small>{it.sub}</small>}</span><span className="tick">✓</span>
            </li>))}
        </ul>, document.body)}
    </span>
  );
}

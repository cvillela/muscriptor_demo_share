// Hover over the map: pick the nearest point (once per animation frame), highlight it, report it for the tooltip and
// the hover sound. Nothing while a drag is in progress.
import { useEffect, useState } from "react";
import type { MapController } from "../../engine/map/controller";
import type { MapBundle } from "../../data/map-bundle";

export interface HoverTip { x: number; y: number; instrument: string; group: string }

export function useHover(ctl: MapController | null, data: MapBundle | null, onPoint: (i: number) => void): HoverTip | null {
  const [tip, setTip] = useState<HoverTip | null>(null);
  useEffect(() => {
    if (!ctl || !data) return;
    const el = ctl.engine.renderer.domElement, L = data.labels;
    let raf = 0, last = -1;
    const show = (i: number, x: number, y: number) => {
      ctl.engine.showHover(i);
      if (i !== last) { last = i; onPoint(i); }
      setTip(i < 0 ? null : { x: Math.min(x, innerWidth - 300), y, instrument: L.instruments[L.instrument[i]!] ?? "", group: L.groups[L.group[i]!] ?? "" });
    };
    const move = (e: PointerEvent) => {
      if (e.buttons || e.pointerType === "touch") return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => show(ctl.engine.pick(e.clientX, e.clientY), e.clientX, e.clientY));
    };
    const leave = () => { cancelAnimationFrame(raf); show(-1, 0, 0); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [ctl, data, onPoint]);
  return tip;
}

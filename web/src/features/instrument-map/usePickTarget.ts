// A to B: while a track waits for its B, a click on the map (not a drag) picks the sound under the pointer.
import { useEffect } from "react";
import type { MapController } from "../../engine/map/controller";
import { playerActions, usePlayerStore } from "../../store/player";

const CLICK_PX = 5;

export function usePickTarget(ctl: MapController | null): void {
  const picking = usePlayerStore((s) => s.picking);
  useEffect(() => {
    if (!ctl || picking < 0) return;
    const el = ctl.engine.renderer.domElement;
    el.style.cursor = "crosshair";
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_PX) { down = null; return; }
      down = null;
      const i = ctl.engine.pick(e.clientX, e.clientY, 16);
      if (i >= 0) playerActions.setTarget?.(picking, i);
    };
    const esc = (e: KeyboardEvent) => { if (e.code === "Escape") usePlayerStore.getState().setPicking(-1); };
    el.addEventListener("pointerdown", onDown); el.addEventListener("pointerup", onUp); addEventListener("keydown", esc);
    return () => { el.style.cursor = ""; el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointerup", onUp); removeEventListener("keydown", esc); };
  }, [ctl, picking]);
}

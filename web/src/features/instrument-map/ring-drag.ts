// A ring is a handle: click it to hear its track's sound; drag it onto another sound to re-voice the track. While
// dragging, the ring follows the pointer, the sound under it is highlighted and named. The map's own orbit controls
// never see these pointer events.
import type { MapController } from "../../engine/map/controller";

const DRAG_START_PX = 4;
const PICK_PX = 16;

export interface RingHandlers {
  click(): void;
  /** The sound under the pointer while dragging (-1 = none). */
  hover(point: number): void;
  drop(point: number): void;
}

export function attachDrag(node: HTMLElement, ctl: MapController, h: RingHandlers): void {
  let down: { x: number; y: number } | null = null, moved = false, over = -1;
  node.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); e.preventDefault();
    try { node.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer: drag still works */ }
    down = { x: e.clientX, y: e.clientY }; moved = false; over = -1;
  });
  node.addEventListener("pointermove", (e) => {
    if (!down) return;
    if (!moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_START_PX) return;
    moved = true;
    node.classList.add("dragging");
    node.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    const i = ctl.engine.pick(e.clientX, e.clientY, PICK_PX);
    if (i !== over) { over = i; ctl.engine.showHover(i); h.hover(i); }
  });
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (!down) return;
    down = null;
    try { node.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    node.classList.remove("dragging");
    ctl.engine.showHover(-1);
    if (!moved) { if (!cancelled) h.click(); return; }
    h.hover(-1);
    if (!cancelled && over >= 0) h.drop(over);
  };
  node.addEventListener("pointerup", (e) => end(e, false));
  node.addEventListener("pointercancel", (e) => end(e, true));
}

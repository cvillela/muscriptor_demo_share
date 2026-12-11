// 3D map navigation: a perspective camera orbiting a target. Scroll zooms
// by a fixed small step per notch (clamped), drag rotates, right/middle-drag or shift+drag moves. No inertia.
// Added for touch screens: two fingers pinch to zoom (and move the map as they travel together).
import * as THREE from "three";

const MIN_R = 0.35, MAX_R = 8, STEP = 0.1;  // ~10% closer or farther per scroll notch

interface Drag { x: number; y: number; pan: boolean }

export class Orbit3D {
  target = new THREE.Vector3();
  r = 3.2;
  theta = 0;
  phi = Math.PI / 2;
  autoRotate = false;
  private drag: Drag | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; x: number; y: number } | null = null;
  private off: (() => void)[] = [];

  constructor(private cam: THREE.PerspectiveCamera, private el: HTMLElement) {
    el.style.touchAction = "none";  // the map handles its own touch gestures
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(type, f as EventListener, o); this.off.push(() => t.removeEventListener(type, f as EventListener));
    };
    on(el, "wheel", (e) => this.wheel(e), { passive: false });
    on(el, "pointerdown", (e) => this.down(e));
    on(window, "pointermove", (e) => this.move(e));
    on(window, "pointerup", (e) => this.up(e));
    on(window, "pointercancel", (e) => this.up(e));
    this.update();
  }

  reset(): void { this.target.set(0, 0, 0); this.r = 3.2; this.theta = 0; this.phi = Math.PI / 2; this.update(); }

  /** Aim at centre from distance r, keeping the angle. */
  frame(centre: [number, number, number], r: number): void {
    this.target.set(...centre); this.r = Math.min(MAX_R, Math.max(MIN_R, r)); this.update();
  }

  private zoomBy(factor: number): void { this.r = Math.min(MAX_R, Math.max(MIN_R, this.r * factor)); }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const notches = Math.max(-3, Math.min(3, (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) / 100));  // one notch ~ 100 px
    this.zoomBy(Math.exp(notches * STEP));
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === "touch") {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) { this.drag = null; this.pinch = this.pinchState(); return; }
    }
    this.drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey };
  }

  private pinchState(): { d: number; x: number; y: number } {
    const [a, b] = [...this.touches.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  private move(e: PointerEvent): void {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.touches.size === 2) {
      const now = this.pinchState();
      if (now.d > 0 && this.pinch.d > 0) this.zoomBy(this.pinch.d / now.d);
      this.pan(now.x - this.pinch.x, now.y - this.pinch.y);
      this.pinch = now; return;
    }
    if (!this.drag) return;
    const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
    this.drag.x = e.clientX; this.drag.y = e.clientY;
    if (this.drag.pan) this.pan(dx, dy);
    else {
      this.theta -= dx * 0.006;
      this.phi = Math.min(Math.PI - 0.05, Math.max(0.05, this.phi - dy * 0.006));
    }
  }

  private pan(dx: number, dy: number): void {  // move the target in the camera's plane, by the distance the cursor covers
    const h = this.el.getBoundingClientRect().height || 1;
    const s = 2 * this.r * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) / h;
    const right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 0), up = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 1);
    this.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
  }

  private up(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    this.drag = null;
  }

  update(): void {
    if (this.autoRotate && !this.drag && !this.pinch) this.theta += 0.002;
    const s = Math.sin(this.phi);
    this.cam.position.set(this.target.x + this.r * s * Math.sin(this.theta), this.target.y + this.r * Math.cos(this.phi),
      this.target.z + this.r * s * Math.cos(this.theta));
    this.cam.lookAt(this.target);
    this.cam.updateMatrixWorld();
  }

  get dragging(): boolean { return !!this.drag || !!this.pinch; }

  dispose(): void { this.off.forEach((f) => f()); this.off = []; }
}

// Map renderer engine : one point cloud that morphs between
// two frames (layers); positions and colours of both live on the GPU, uniform uT (0..1) drives a staggered per-point
// morph. Plain three.js, adaptive pixel density, frames drawn only while something changes or moves. Picking on the
// CPU follows the morph. The canvas always renders at the screen's own pixel density: never scale it with CSS.
import * as THREE from "three";
import { Orbit3D } from "./controls3d";
import { morphPos, morphT } from "./morph";
import { Pulses, pulseUniforms, type PulseUniforms } from "./pulses";
import { Quality } from "./quality";
import { FRAG, VERT } from "./shaders";

const U = { uT: 1, uStagger: 0, uArc: 0, uSize: 3, uTime: 0, uDrift: 0, uFlow: 1, uFlowScale: 2, uFlowSpeed: .3,
  uShimmer: 0, uPx: 1, uDim: .12, uOpacity: .85, uGlow: 0, uEdge: 0, uFocusDist: 3.2, uAperture: 0, uFog: 0, uFogStart: .8 };
export type ScalarUniform = keyof typeof U;
export type ColorUniform = "uEdgeCol" | "uFogCol" | "uPulseCol";

/** One layer as the GPU gets it: positions and colours (n*3), hidden flags (n). */
export interface Frame { pos: Float32Array; col: Float32Array; hid: Float32Array }
type Uniforms = PulseUniforms & Record<ScalarUniform, { value: number }> & { uEdgeCol: { value: THREE.Color }; uFogCol: { value: THREE.Color } };

export class MapEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(45, 1, .02, 50);
  readonly controls: Orbit3D;
  readonly quality: Quality;
  readonly pulses: Pulses;
  readonly uniforms: Uniforms;
  n = 0;
  focusOffset = 1;
  dirty = true;
  onFrame: (() => void) | null = null;
  busy: (() => boolean) | null = null;
  onError: ((msg: string) => void) | null = null;
  /** Called after each drawn frame (overlays that follow points, e.g. the track rings). */
  readonly onRender = new Set<() => void>();
  private scene = new THREE.Scene();
  private material: THREE.ShaderMaterial;
  private geom: THREE.BufferGeometry | null = null;
  private points: THREE.Points | null = null;
  private hoverGeom = new THREE.BufferGeometry();
  private hover: THREE.Points;
  private morph = { arc: 0, stagger: 0 };
  private f: { f0: Frame; f1: Frame; focus: Float32Array; phase: Float32Array; delay: Float32Array } | null = null;
  private last = { cam: new THREE.Matrix4(), t: 0 };
  private clock = new THREE.Clock();
  private offset: [number, number] = [0, 0];
  private ro: ResizeObserver;

  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    Object.assign(this.renderer.domElement.style, { width: "100%", height: "100%", display: "block" });
    el.appendChild(this.renderer.domElement);
    this.renderer.debug.onShaderError = (gl, _p, vs, fs) => {
      const msg = `${gl.getShaderInfoLog(vs) || ""} ${gl.getShaderInfoLog(fs) || ""}`.trim();
      console.error(msg); this.onError?.(msg);
    };
    this.uniforms = { ...Object.fromEntries(Object.entries(U).map(([k, v]) => [k, { value: v }])),
      uEdgeCol: { value: new THREE.Color(0) }, uFogCol: { value: new THREE.Color(0) }, ...pulseUniforms() } as Uniforms;
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms as unknown as Record<string, THREE.IUniform>, transparent: true, depthWrite: false });
    this.hoverGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.hover = new THREE.Points(this.hoverGeom, new THREE.PointsMaterial({ size: 14, sizeAttenuation: false, color: 0xffffff,
      transparent: true, opacity: .9, depthTest: false }));
    this.hover.visible = false; this.hover.renderOrder = 2; this.scene.add(this.hover);
    this.controls = new Orbit3D(this.camera, this.renderer.domElement);
    this.renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
    this.renderer.domElement.addEventListener("dblclick", () => this.fitView());
    this.quality = new Quality(this.renderer);
    this.quality.onChange = (px) => { this.uniforms.uPx.value = px; this.resize(); };
    this.uniforms.uPx.value = this.renderer.getPixelRatio();
    this.pulses = new Pulses({ uniforms: this.uniforms, ready: () => !!this.f, randomVisiblePoint: () => this.randomVisiblePoint() });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  set(name: ScalarUniform, v: number): void {
    this.uniforms[name].value = v; this.dirty = true;
    if (name === "uArc") this.morph.arc = v;
    if (name === "uStagger") this.morph.stagger = v;
  }
  /** Raw sRGB values: the shader writes them straight to the screen. */
  setColor(name: ColorUniform, css: string): void {
    const h = parseInt(css.slice(1), 16);
    this.uniforms[name].value.setRGB((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255, THREE.LinearSRGBColorSpace);
    this.dirty = true;
  }
  setBlend(additive: boolean): void { this.material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending; this.material.needsUpdate = true; this.dirty = true; }
  setBackground(css: string): void { this.renderer.setClearColor(new THREE.Color(css)); this.setColor("uFogCol", css); }
  setAutoRotate(on: boolean): void { this.controls.autoRotate = on; this.dirty = true; }
  get dragging(): boolean { return this.controls.dragging; }

  /** Morph from f0 to f1; focus: n (1 = shown); delay: n (0..1); phase: n. */
  setFrames(f0: Frame, f1: Frame, focus: Float32Array, phase: Float32Array, delay: Float32Array): void {
    if (!this.points || !this.geom || this.n !== f0.pos.length / 3) {
      if (this.points && this.geom) { this.scene.remove(this.points); this.geom.dispose(); }
      this.n = f0.pos.length / 3; this.geom = new THREE.BufferGeometry();
      this.geom.setAttribute("position", new THREE.BufferAttribute(f0.pos, 3));
      this.points = new THREE.Points(this.geom, this.material); this.points.frustumCulled = false; this.scene.add(this.points);
    }
    const g = this.geom, set = (k: string, a: Float32Array, d: number) => g.setAttribute(k, new THREE.BufferAttribute(a, d));
    set("pos0", f0.pos, 3); set("pos1", f1.pos, 3); set("col0", f0.col, 3); set("col1", f1.col, 3);
    set("focus", focus, 1); set("phase", phase, 1); set("hid0", f0.hid, 1); set("hid1", f1.hid, 1); set("delay", delay, 1);
    this.f = { f0, f1, focus, phase, delay }; this.dirty = true;
  }

  /** Where point i is now (morph, without drift), and whether it is visible. */
  pointAt(i: number, out: [number, number, number] = [0, 0, 0]): { p: [number, number, number]; visible: boolean } {
    const f = this.f!;
    const e = morphT(this.uniforms.uT.value, f.delay[i]!, this.morph.stagger);
    morphPos(f.f0.pos, f.f1.pos, i, e, this.morph.arc, f.phase[i]!, out);
    return { p: out, visible: f.focus[i]! > .5 && (e < .5 ? f.f0.hid : f.f1.hid)[i]! < .5 };
  }

  private randomVisiblePoint(): [number, number, number] | null {
    for (let tries = 0; tries < 20; tries++) { const q = this.pointAt(Math.floor(Math.random() * this.n)); if (q.visible) return q.p; }
    return null;
  }

  /** Aim the orbit at the visible points of the current layer. */
  fitView(): void {
    if (!this.f) { this.controls.reset(); return; }
    const p = this.f.f1.pos, h = this.f.f1.hid, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.n; i++) if (h[i]! < .5 && this.f.focus[i]! > .5)
      for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j]!, p[3 * i + j]!); hi[j] = Math.max(hi[j]!, p[3 * i + j]!); }
    if (!(hi[0]! >= lo[0]!)) return;
    const r = Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2;
    this.controls.frame([(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2], r / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.05);
    this.dirty = true;
  }

  /** Move the map's centre on screen by (dx, dy) CSS px (e.g. above the bottom panels). Camera only: the look is unchanged. */
  setCentreOffset(dx: number, dy: number): void { this.offset = [dx, dy]; this.resize(); }

  resize(): void {
    const w = this.el.clientWidth, h = this.el.clientHeight || w;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, -this.offset[0], -this.offset[1], w, h);
    this.camera.updateProjectionMatrix(); this.dirty = true;
  }

  private moving(now: number): boolean {  // does anything animate this frame?
    const u = this.uniforms;
    return this.dirty || this.controls.autoRotate || this.controls.dragging || u.uDrift.value > 0 || u.uShimmer.value > 0 ||
      this.pulses.active(now) || !!this.busy?.();
  }

  private frame(): void {
    const now = this.clock.getElapsedTime(), ms = performance.now();
    this.uniforms.uTime.value = now;
    this.pulses.tick(now);
    this.onFrame?.();
    this.controls.update();
    this.uniforms.uFocusDist.value = this.controls.r * this.focusOffset;
    const camMoved = !this.last.cam.equals(this.camera.matrixWorld);
    if (!camMoved && !this.moving(now)) { this.last.t = 0; return; }  // idle: keep the last image
    this.last.cam.copy(this.camera.matrixWorld); this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.onRender.forEach((f) => f());
    this.quality.frame(this.last.t ? ms - this.last.t : 0);
    this.last.t = ms;
  }

  /** Index of the visible point nearest a client position, within maxPx pixels, or -1. */
  pick(clientX: number, clientY: number, maxPx = 10): number {
    if (!this.f) return -1;
    const r = this.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3(), q: [number, number, number] = [0, 0, 0];
    const mx = (clientX - r.left) / r.width * 2 - 1, my = -((clientY - r.top) / r.height * 2 - 1);
    const m = this.camera.projectionMatrix.clone().multiply(this.camera.matrixWorldInverse);
    let best = -1, bd = (maxPx * 2 / r.width) ** 2;
    for (let i = 0; i < this.n; i++) {
      if (!this.pointAt(i, q).visible) continue;
      v.set(q[0], q[1], q[2]).applyMatrix4(m);
      const d = (v.x - mx) ** 2 + ((v.y - my) * r.height / r.width) ** 2;
      if (d < bd && v.z < 1) { bd = d; best = i; }
    }
    return best;
  }

  showHover(i: number): void {
    this.hover.visible = i >= 0; this.dirty = true;
    if (i < 0) return;
    const q = this.pointAt(i).p, p = this.hoverGeom.attributes.position as THREE.BufferAttribute;
    p.setXYZ(0, q[0], q[1], q[2]); p.needsUpdate = true;
  }

  /** Screen position (CSS px within the canvas) of point i now, or null when behind the camera. */
  project(i: number, out = new THREE.Vector3()): [number, number] | null {
    return this.projectXYZ(this.pointAt(i).p, out);
  }

  /** Screen position (CSS px within the canvas) of a map-space position, or null when behind the camera. */
  projectXYZ(q: readonly number[], out = new THREE.Vector3()): [number, number] | null {
    out.set(q[0]!, q[1]!, q[2]!).project(this.camera);
    if (out.z > 1) return null;
    return [(out.x + 1) / 2 * this.el.clientWidth, (1 - out.y) / 2 * this.el.clientHeight];
  }

  dispose(): void { this.renderer.setAnimationLoop(null); this.ro.disconnect(); this.controls.dispose(); this.renderer.dispose(); this.el.innerHTML = ""; }
}

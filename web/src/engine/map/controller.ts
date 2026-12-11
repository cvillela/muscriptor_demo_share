// The instrument map as the page uses it: the two shipped maps, their six layers, the layer morph and the colour modes,
// on top of MapEngine. Framework-free: the React view calls these methods; per-frame work stays here (engine.onFrame).
import { applyFloor, categoryColours, familyGroupPalettes, umapColours, type Rgb } from "./colours";
import { MapEngine, type Frame } from "./engine";
import { applyLook, colourContrast, colourFloor, morphSeconds, staggerOrder, type Look } from "./look";
import { delays, phases } from "./morph";

export type ColourMode = "umap" | "family" | "group";

export interface MapData { layers: number[]; defaultLayer: number; positions: Float32Array[]; colours: Float32Array[]; look: Look }
export interface PointLabels { family: number[]; group: number[]; group_family: number[]; families: string[] }

export interface MapControllerEvents {
  /** Every frame of a morph between two layers, t 0..1 (drives <model-flow>). */
  onMorph?: (from: number, to: number, t: number) => void;
  /** The layer shown, once a morph ends or a layer is set without one. */
  onLayer?: (layer: number) => void;
}

export class MapController {
  readonly engine: MapEngine;
  private maps: Record<string, MapData>;
  private name: string;
  private k: number;
  private mode: ColourMode = "umap";
  private phase: Float32Array;
  private focus: Float32Array;
  private hidden: Float32Array;
  private pal: { family: Rgb[]; group: Rgb[] };
  private anim: { t0: number; from: number; to: number } | null = null;

  constructor(el: HTMLElement, maps: Record<string, MapData>, first: string, private labels: PointLabels, private ev: MapControllerEvents = {}) {
    this.maps = maps; this.name = first;
    const m = this.map;
    this.k = m.layers.indexOf(m.defaultLayer);
    const n = m.positions[0]!.length / 3;
    this.phase = phases(n); this.focus = new Float32Array(n).fill(1); this.hidden = new Float32Array(n);  // no hidden points
    this.pal = familyGroupPalettes(labels.families.length, labels.group_family);
    this.engine = new MapEngine(el);
    this.engine.onFrame = () => this.step();
    this.engine.busy = () => !!this.anim;
    this.useMap(first);
    this.engine.fitView();
  }

  private get map(): MapData { return this.maps[this.name]!; }
  get layer(): number { return this.map.layers[this.k]!; }
  get layers(): number[] { return this.map.layers; }
  get mapName(): string { return this.name; }
  get colourMode(): ColourMode { return this.mode; }

  private frame(k: number): Frame {
    const m = this.map, look = m.look;
    const base = this.mode === "umap" ? umapColours(m.colours[k]!, colourContrast(look))
      : categoryColours(this.mode === "family" ? this.labels.family : this.labels.group, this.pal[this.mode]);
    return { pos: m.positions[k]!, col: applyFloor(base, colourFloor(look)), hid: this.hidden };
  }

  /** Show layer k's frame without a morph (map switch, colour change, first draw). */
  private still(k: number): void {
    const f = this.frame(k);
    this.engine.setFrames(f, f, this.focus, this.phase, delays(staggerOrder(this.map.look), f.pos, this.labels.group, this.phase));
    this.engine.set("uT", 1);
  }

  private useMap(name: string): void {
    this.name = name; this.anim = null;
    applyLook(this.engine, this.map.look);
    this.still(this.k);
    this.ev.onLayer?.(this.layer);
  }

  /** Switch between the shipped maps, keeping the layer. */
  setMap(name: string): void { if (name !== this.name && this.maps[name]) { this.useMap(name); this.engine.fitView(); } }

  setColourMode(mode: ColourMode): void { if (mode !== this.mode) { this.mode = mode; this.anim = null; this.still(this.k); } }

  /** Morph to a layer (by its number, e.g. 13), as the lab does: staggered, over the look's morph time. */
  showLayer(layer: number, animate = true): void {
    const to = this.map.layers.indexOf(layer);
    if (to < 0 || to === this.k) return;
    const from = this.k;
    this.k = to;
    const f0 = this.frame(from), f1 = this.frame(to);
    this.engine.setFrames(f0, f1, this.focus, this.phase, delays(staggerOrder(this.map.look), f1.pos, this.labels.group, this.phase));
    this.engine.set("uT", animate ? 0 : 1);
    this.anim = animate ? { t0: performance.now(), from: this.map.layers[from]!, to: layer } : null;
    if (!animate) this.ev.onLayer?.(layer);
  }

  private step(): void {  // per frame: advance the morph linearly; each point eases on its own (shaders)
    if (!this.anim) return;
    const u = Math.min(1, (performance.now() - this.anim.t0) / (morphSeconds(this.map.look) * 1000));
    this.engine.set("uT", u);
    this.ev.onMorph?.(this.anim.from, this.anim.to, u);
    if (u >= 1) { const to = this.anim.to; this.anim = null; this.ev.onLayer?.(to); }
  }

  /** Where an overlay at per-layer positions (map units, one [x, y, z] per layer of this map) is now: follows the
   *  morph (eased, without the per-point stagger). */
  overlayAt(perLayer: number[][], out: [number, number, number] = [0, 0, 0]): [number, number, number] {
    const t = this.engine.uniforms.uT.value, e = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    const to = perLayer[this.k] ?? [0, 0, 0], from = this.anim ? perLayer[this.map.layers.indexOf(this.anim.from)] ?? to : to;
    for (let j = 0; j < 3; j++) out[j] = from[j]! + (to[j]! - from[j]!) * (this.anim ? e : 1);
    return out;
  }

  dispose(): void { this.engine.dispose(); }
}

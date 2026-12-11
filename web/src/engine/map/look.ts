// A map's final look (maps/<map>/look.json) applied to the engine control by control.
// Missing keys fall back to the defaults.
import type { MapEngine } from "./engine";

export type Look = Record<string, number | string | boolean>;

/** The lab's control defaults (looks.js), used when a key is missing from look.json. */
export const LOOK_DEFAULTS: Look = {
  contrast: 1.5, floor: .3, size: 4.5, opacity: .85, glow: .3, blend: "normal", edge: .05, edgeCol: "#000000", bg: "#0b0d12",
  morph: 2.4, stagger: .2, order: "centre", arc: .2, drift: .4, driftStyle: "jitter", flowScale: 4.5, flowSpeed: .65,
  shimmer: .6, rotate: false, dof: .12, focus: 1, fog: .2, fogStart: 1.3, pStr: .5, pRate: .8, pSpeed: .28, pVary: .35,
  pWidth: .05, pLife: 3, pCol: "#ffffff",
};

const num = (look: Look, k: string): number => Number(look[k] ?? LOOK_DEFAULTS[k]);
const str = (look: Look, k: string): string => String(look[k] ?? LOOK_DEFAULTS[k]);

/** Apply every renderer setting of the look. Morph time, stagger order and colour settings are read by the caller. */
export function applyLook(e: MapEngine, look: Look): void {
  e.set("uSize", num(look, "size")); e.set("uOpacity", num(look, "opacity")); e.set("uGlow", num(look, "glow"));
  e.setBlend(str(look, "blend") === "additive");
  e.set("uEdge", num(look, "edge")); e.setColor("uEdgeCol", str(look, "edgeCol")); e.setBackground(str(look, "bg"));
  e.set("uStagger", num(look, "stagger")); e.set("uArc", num(look, "arc"));
  e.set("uDrift", num(look, "drift")); e.set("uFlow", str(look, "driftStyle") === "flow" ? 1 : 0);
  e.set("uFlowScale", num(look, "flowScale")); e.set("uFlowSpeed", num(look, "flowSpeed")); e.set("uShimmer", num(look, "shimmer"));
  e.set("uAperture", num(look, "dof") * .5); e.focusOffset = num(look, "focus");
  e.set("uFog", num(look, "fog")); e.set("uFogStart", num(look, "fogStart"));
  applyPulses(e, look);
}

function applyPulses(e: MapEngine, look: Look): void {
  const strength = num(look, "pStr");
  e.uniforms.uPulseStr.value = strength; if (!strength) e.pulses.clear();
  e.pulses.rate = num(look, "pRate"); e.pulses.speed = num(look, "pSpeed"); e.pulses.vary = num(look, "pVary");
  e.uniforms.uPulseW.value = num(look, "pWidth"); e.uniforms.uPulseLife.value = num(look, "pLife");
  e.setColor("uPulseCol", str(look, "pCol"));
  e.dirty = true;
}

export const morphSeconds = (look: Look): number => num(look, "morph");
export const staggerOrder = (look: Look): string => str(look, "order");
export const colourContrast = (look: Look): number => num(look, "contrast");
export const colourFloor = (look: Look): number => num(look, "floor");

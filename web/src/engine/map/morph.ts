// CPU mirror of the shader's per-point morph, for hover, picking, markers and
// pulse origins, and the per-point start delays that make a layer change sweep across the map.

const ease = (t: number): number => (t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** This point's eased progress, as morphT() in the shader. */
export function morphT(uT: number, delay: number, stagger: number): number {
  return ease(Math.min(1, Math.max(0, (uT - delay * stagger) / Math.max(1 - stagger, 1e-3))));
}

type Vec3 = [number, number, number];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Position of point i (written to out), as morphPos() in the shader, without drift. */
export function morphPos(f0: Float32Array, f1: Float32Array, i: number, e: number, arc: number, phase: number, out: Vec3): Vec3 {
  const k = 3 * i, d: Vec3 = [f1[k]! - f0[k]!, f1[k + 1]! - f0[k + 1]!, f1[k + 2]! - f0[k + 2]!];
  for (let j = 0; j < 3; j++) out[j] = f0[k + j]! + d[j]! * e;
  const L = Math.hypot(d[0], d[1], d[2]);
  if (L < 1e-5 || !arc) return out;
  const n: Vec3 = [d[0] / L, d[1] / L, d[2] / L], up: Vec3 = Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
  let s1 = cross(n, up); const m = Math.hypot(...s1); s1 = [s1[0] / m, s1[1] / m, s1[2] / m];
  const s2 = cross(n, s1), a = phase * 6.2832, h = arc * L * Math.sin(Math.PI * e);
  for (let j = 0; j < 3; j++) out[j] = out[j]! + (Math.cos(a) * s1[j]! + Math.sin(a) * s2[j]!) * h;
  return out;
}

export type StaggerOrder = "random" | "centre" | "island" | "sweep";

/** Start delays (0..1) per point: "random", "centre" (inside out), "island" (each group as one), "sweep" (left to right). */
export function delays(order: StaggerOrder | string, pos1: Float32Array, isl: ArrayLike<number>, phase: Float32Array): Float32Array {
  const n = phase.length, out = new Float32Array(n);
  if (order === "random") return out.map((_, i) => phase[i]!);
  if (order === "island") {
    const r: Record<number, number> = {};
    for (let i = 0; i < n; i++) { const g = isl[i]!; out[i] = r[g] ??= ((g * 2654435761) % 4294967296) / 4294967296; }
    return out;
  }
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = order === "sweep" ? pos1[3 * i]! : Math.hypot(pos1[3 * i]!, pos1[3 * i + 1]!, pos1[3 * i + 2]!);
  let lo = Infinity, hi = -Infinity;
  for (const x of v) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  for (let i = 0; i < n; i++) out[i] = (v[i]! - lo) / Math.max(hi - lo, 1e-9);
  return out;
}

/** Stable per-point phase in 0..1 (labdata.js phases). */
export function phases(n: number): Float32Array {
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) p[i] = ((i * 2654435761) % 4294967296) / 4294967296;
  return p;
}

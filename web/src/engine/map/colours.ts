// Point colours: the map's own three colour dims with
// contrast, or categorical colours by instrument family or group; then the brightness floor (Rec. 709 luma).

export type Rgb = [number, number, number];

/** UMAP colour dims (0..1): c = clamp(0.5 + (u - 0.5) * contrast). */
export function umapColours(u: Float32Array, contrast: number): Float32Array {
  const c = new Float32Array(u.length);
  for (let j = 0; j < c.length; j++) c[j] = Math.min(1, Math.max(0, .5 + (u[j]! - .5) * contrast));
  return c;
}

/** One palette colour per point, from per-point indices into the palette. */
export function categoryColours(idx: ArrayLike<number>, palette: Rgb[]): Float32Array {
  const c = new Float32Array(idx.length * 3);
  for (let i = 0; i < idx.length; i++) c.set(palette[idx[i]!] ?? [.5, .5, .5], i * 3);
  return c;
}

/** Points darker than `floor` are lifted by the same amount on r, g and b (the hue stays). In place. */
export function applyFloor(c: Float32Array, floor: number): Float32Array {
  for (let i = 0; i < c.length; i += 3) {
    const y = .2126 * c[i]! + .7152 * c[i + 1]! + .0722 * c[i + 2]!;
    if (y < floor) for (let k = 0; k < 3; k++) c[i + k] = Math.min(1, c[i + k]! + floor - y);
  }
  return c;
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l), f = (k: number) => { const x = (k + h / 30) % 12; return l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)); };
  return [f(0), f(8), f(4)];
}

/** Families spaced in hue; each group varies lightness inside its family's hue (labdata.js palettes). */
export function familyGroupPalettes(nFamilies: number, groupFamily: number[]): { family: Rgb[]; group: Rgb[] } {
  const hue = (f: number) => (f * 360 / nFamilies + 15) % 360;
  const family = Array.from({ length: nFamilies }, (_, f) => hslToRgb(hue(f), .7, .55));
  const byFam: Record<number, number[]> = {};
  groupFamily.forEach((f, i) => (byFam[f] ??= []).push(i));
  const group: Rgb[] = [];
  for (const [f, list] of Object.entries(byFam))
    list.forEach((i, k) => (group[i] = hslToRgb(hue(+f), .75, .35 + .35 * (list.length > 1 ? k / (list.length - 1) : .5))));
  return { family, group };
}

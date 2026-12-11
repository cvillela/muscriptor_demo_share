// The shipped instrument maps, read from the release folder as it is:
// manifest.json, <map>/positions.f32 and <map>/colours.f32 (float32 [layers][n][3], little-endian), <map>/look.json,
// and labels.json (family, group and instrument names per point). Point i is the same sound
// in every file. Per-layer arrays are zero-copy views of the fetched buffers.
import { assertLittleEndian } from "./binary";
import { ContractError } from "./contract-error";
import { fetchBytes, fetchJson, type FetchOptions } from "./fetch";

export interface ReleaseManifest {
  n: number;
  layers: number[];
  default_layer: number;
  maps: Record<string, { files: { positions: string; colours: string; look: string } }>;
}

export interface MapLabels {
  families: string[];
  groups: string[];
  group_family: number[];
  instruments: string[];
  family: number[];
  group: number[];
  instrument: number[];
  /** Per point: the pitch its sound is filed under (drums: the GM drum note), its rendered range, 1 = drum piece. */
  home_pitch: number[];
  range_low: number[];
  range_high: number[];
  drum: number[];
  /** 1 = verified to play at its filed pitch (octave survey); 0 = unclear. Missing in older files = all 1. */
  pitch_ok?: number[];
}

export interface LoadedMap {
  name: string;
  layers: number[];
  defaultLayer: number;
  /** positions[k], colours[k]: float32 [n*3] for layers[k]. */
  positions: Float32Array[];
  colours: Float32Array[];
  look: Record<string, number | string | boolean>;
}

function checkManifest(m: unknown): ReleaseManifest {
  const x = m as ReleaseManifest;
  if (!x || !Number.isInteger(x.n) || x.n <= 0 || !Array.isArray(x.layers) || !x.layers.includes(x.default_layer) || !x.maps)
    throw new ContractError("release manifest: missing n, layers, default_layer or maps");
  return x;
}

/** Split a float32 [layers][n][3] buffer into one view per layer, after checking its size. */
export function layerViews(buf: ArrayBuffer, layers: number, n: number, label: string): Float32Array[] {
  const per = n * 3;
  if (buf.byteLength !== layers * per * 4)
    throw new ContractError(`${label}: ${buf.byteLength} bytes, expected ${layers * per * 4} (${layers} layers × ${n} × 3 float32)`);
  return Array.from({ length: layers }, (_, k) => new Float32Array(buf, k * per * 4, per));
}

export async function loadManifest(base: string, opts: FetchOptions = {}): Promise<ReleaseManifest> {
  return checkManifest(await fetchJson(`${base}/manifest.json`, opts));
}

export async function loadMap(base: string, man: ReleaseManifest, name: string, opts: FetchOptions = {}): Promise<LoadedMap> {
  assertLittleEndian();
  const entry = man.maps[name];
  if (!entry) throw new ContractError(`release manifest: no map "${name}"`);
  const [pos, col, look] = await Promise.all([fetchBytes(`${base}/${entry.files.positions}`, opts),
    fetchBytes(`${base}/${entry.files.colours}`, opts), fetchJson(`${base}/${entry.files.look}`, opts)]);
  const L = man.layers.length;
  return { name, layers: man.layers, defaultLayer: man.default_layer, positions: layerViews(pos, L, man.n, `${name} positions`),
    colours: layerViews(col, L, man.n, `${name} colours`), look: look as LoadedMap["look"] };
}

export async function loadLabels(base: string, man: ReleaseManifest, opts: FetchOptions = {}): Promise<MapLabels> {
  const x = await fetchJson(`${base}/labels.json`, opts) as MapLabels;
  for (const k of ["family", "group", "instrument", "home_pitch", "range_low", "range_high", "drum"] as const)
    if (!Array.isArray(x?.[k]) || x[k].length !== man.n) throw new ContractError(`labels.json: ${k} must have ${man.n} entries`);
  return x;
}

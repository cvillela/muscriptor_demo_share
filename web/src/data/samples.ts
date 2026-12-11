// SampleManifest -> the audio engine's SampleSource. One file per (sound, pitch) from `url_template`, or, when
// `pack` is present (optional), one HTTP Range request into the sound's pack, located by its JSON
// index. Relative URLs resolve against the folder of samples.json. point_ids go into templates verbatim.
import type { SampleSource } from "../engine/audio/types";
import { ContractError } from "./contract-error";
import { type ByteRange, type FetchOptions, fetchBytes, fetchJson, resolveUrl } from "./fetch";
import { checkSchema } from "./schema-check";
import type { SampleManifest, SamplePack } from "./types/samples";
import { samplesSchema } from "./types/samples.schema";

/** A pack index: MIDI pitch -> [byte_offset, byte_length]. */
export type PackIndex = ReadonlyMap<number, ByteRange>;

export function validateSampleManifest(json: unknown): SampleManifest {
  return checkSchema<SampleManifest>(json, samplesSchema, "samples.json");
}

/** Fills a template's {point_id} (verbatim, not URL-encoded, binary.md) and {pitch}. */
export function fillTemplate(template: string, pointId: string, pitch?: number): string {
  const withId = template.replaceAll("{point_id}", pointId);
  return pitch === undefined ? withId : withId.replaceAll("{pitch}", String(pitch));
}

function isCount(v: unknown, min: number): v is number {
  return Number.isInteger(v) && (v as number) >= min;
}

/** Checks a parsed pack index ({"<pitch>": [offset, length]}). */
export function parsePackIndex(json: unknown, label: string): PackIndex {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new ContractError(`${label}: expected an object pitch -> [byte_offset, byte_length]`);
  }
  const index = new Map<number, ByteRange>();
  for (const [key, entry] of Object.entries(json)) {
    const pitch = Number(key);
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || String(pitch) !== key) {
      throw new ContractError(`${label}: key "${key}" is not a MIDI pitch 0-127`);
    }
    if (!Array.isArray(entry) || entry.length !== 2 || !isCount(entry[0], 0) || !isCount(entry[1], 1)) {
      throw new ContractError(`${label}: pitch ${key} must map to [byte_offset >= 0, byte_length >= 1]`);
    }
    index.set(pitch, { offset: entry[0], length: entry[1] });
  }
  return index;
}

/** Waits for `promise` unless `signal` aborts first (the shared index fetch itself keeps going). */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

class PackIndexCache {
  private readonly pending = new Map<string, Promise<PackIndex>>();

  constructor(private readonly pack: SamplePack, private readonly base: string, private readonly opts: FetchOptions) {}

  get(pointId: string): Promise<PackIndex> {
    let index = this.pending.get(pointId);
    if (index === undefined) {
      const url = resolveUrl(fillTemplate(this.pack.index_url_template, pointId), this.base);
      index = fetchJson(url, this.opts).then((json) => parsePackIndex(json, url));
      // A failed index is not cached, so a later request tries again.
      index.catch(() => this.pending.delete(pointId));
      this.pending.set(pointId, index);
    }
    return index;
  }
}

function pointIdOf(pointIds: readonly string[], point: number): string {
  const id = pointIds[point];
  if (id === undefined) throw new RangeError(`no point ${point} (the points table has ${pointIds.length})`);
  return id;
}

/**
 * A SampleSource over `manifest`. `pointIds` is the points table's point_id column (row = point);
 * `baseUrl` is samples.json's URL. `opts` sets retries and the fetch used; each load's own signal cancels it.
 */
export function createSampleSource(
  manifest: SampleManifest, pointIds: readonly string[], baseUrl: string, opts: FetchOptions = {},
): SampleSource {
  const pack = manifest.pack;
  const indexes = pack === null ? null : new PackIndexCache(pack, baseUrl, opts);
  return {
    async load(point: number, pitch: number, signal: AbortSignal): Promise<ArrayBuffer> {
      if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) throw new RangeError(`pitch ${pitch} is not 0-127`);
      const pointId = pointIdOf(pointIds, point);
      const fetchOpts = { ...opts, signal };
      if (pack === null || indexes === null) {
        return fetchBytes(resolveUrl(fillTemplate(manifest.url_template, pointId, pitch), baseUrl), fetchOpts);
      }
      const index = await untilAborted(indexes.get(pointId), signal);
      const range = index.get(pitch);
      if (range === undefined) throw new ContractError(`pack of ${pointId} has no pitch ${pitch}`);
      return fetchBytes(resolveUrl(fillTemplate(pack.url_template, pointId), baseUrl), fetchOpts, range);
    },
  };
}

/** Fetches samples.json at `url` and returns its manifest and a SampleSource over it. */
export async function loadSampleSource(
  url: string, pointIds: readonly string[], opts: FetchOptions = {},
): Promise<{ manifest: SampleManifest; source: SampleSource }> {
  const manifest = validateSampleManifest(await fetchJson(url, opts));
  // The source outlives this call: each load brings its own signal.
  return { manifest, source: createSampleSource(manifest, pointIds, url, { ...opts, signal: undefined }) };
}

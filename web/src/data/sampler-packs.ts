// Playback samples from the sample packs, under anonymous point ids: `packs/<point_id>.json` = {pitch: [byte_offset,
// n_bytes]} and `packs/<point_id>.bin` = one complete Opus/WebM file per note back to back (contract SampleManifest.pack).
// A note is fetched with an HTTP Range request, so only the pitches a song plays are downloaded.
import { ContractError } from "./contract-error";
import { fetchBytes, fetchJson, type FetchOptions } from "./fetch";

/** pitch -> [byte_offset, byte_length] in the point's .bin. */
export type PackIndex = Record<string, [number, number]>;

export class PackSampleSource {
  private indexes = new Map<number, Promise<PackIndex>>();

  constructor(private base: string, private pointIds: readonly string[], private opts: FetchOptions = {}) {}

  /** The pack index of point i (fetched once). */
  index(point: number): Promise<PackIndex> {
    let p = this.indexes.get(point);
    if (!p) {
      const id = this.pointIds[point];
      if (id === undefined) return Promise.reject(new ContractError(`no sound for point ${point}`));
      p = fetchJson(`${this.base}/${id}.json`, this.opts).then((x) => x as PackIndex);
      p.catch(() => this.indexes.delete(point));  // a failed index may be retried later
      this.indexes.set(point, p);
    }
    return p;
  }

  /** Encoded bytes of point i at a pitch (SampleSource for the audio engine). */
  async load(point: number, pitch: number, signal: AbortSignal): Promise<ArrayBuffer> {
    const ix = await this.index(point);
    const at = ix[String(pitch)];
    if (!at) throw new ContractError(`point ${point} has no sample at pitch ${pitch}`);
    return fetchBytes(`${this.base}/${this.pointIds[point]!}.bin`, { ...this.opts, signal }, { offset: at[0], length: at[1] });
  }
}

/** point_id.json: one anonymous id per point, release row order. */
export async function loadPointIds(url: string, n: number, opts: FetchOptions = {}): Promise<string[]> {
  const ids = await fetchJson(url, opts);
  if (!Array.isArray(ids) || ids.length !== n || !ids.every((x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x)))
    throw new ContractError(`point_id.json must list ${n} 16-hex ids`);
  return ids as string[];
}

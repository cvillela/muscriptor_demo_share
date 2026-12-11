// PointsManifest -> typed-array columns (zero-copy views), maps, string tables and the audio engine's PointInfo[].
// Every file is checked against the manifest: dtype, byte length = n x itemsize, row rules.
import type { PointInfo } from "../engine/audio/types";
import { type TypedColumn, typedView, typedViewOf } from "./binary";
import { type FetchOptions, fetchAll, fetchBytes, fetchJson, resolveUrl } from "./fetch";
import { pointInfos } from "./points-info";
import { NAMED_COLUMNS, validatePointsManifest } from "./points-manifest";
import { checkPointRows, type PointColumnArrays } from "./points-rows";
import { checkStringTables, type PointStrings, type RawStringTables, pointIndex } from "./points-strings";
import type { BinaryFile, MapCoords, PointsManifest } from "./types/points";

export interface PointMap {
  readonly id: string;
  readonly meta: MapCoords;
  /** float32 [n * dims]: x0 y0 [z0] x1 y1 [z1] ...; NaN on every axis = no position. */
  readonly coords: Float32Array;
}

export interface PointsTable {
  readonly manifest: PointsManifest;
  readonly n: number;
  readonly columns: PointColumnArrays;
  /** Columns beyond the named ones, by name, in their manifest dtype. */
  readonly extra: ReadonlyMap<string, TypedColumn>;
  readonly maps: ReadonlyMap<string, PointMap>;
  readonly strings: PointStrings;
  /** point_id -> row (durable references such as presets use point_id). */
  readonly pointIndex: ReadonlyMap<string, number>;
  /** the audio engine's per-point info; views are made lazily, not one object per point. */
  readonly info: readonly PointInfo[];
}

/** The raw bytes and parsed JSON a points table is decoded from, keyed by manifest-relative path. */
export interface PointsFiles {
  readonly binary: ReadonlyMap<string, ArrayBuffer>;
  readonly strings: RawStringTables;
}

const STRING_TABLES = ["point_id", "instruments", "groups"] as const;

function fileOf(files: PointsFiles, path: string): ArrayBuffer {
  const buf = files.binary.get(path);
  if (buf === undefined) throw new Error(`points: file ${path} was not loaded`);
  return buf;
}

function namedColumns(m: PointsManifest, files: PointsFiles): PointColumnArrays {
  const u8 = (name: (typeof NAMED_COLUMNS)[number]) =>
    typedViewOf(fileOf(files, m.columns[name].file), "uint8", m.n, `points column ${name} (${m.columns[name].file})`);
  const u16 = (name: "instrument") =>
    typedViewOf(fileOf(files, m.columns[name].file), "uint16", m.n, `points column ${name} (${m.columns[name].file})`);
  return {
    groupId: u8("group_id"), isDrum: u8("is_drum"), homePitch: u8("home_pitch"), rangeLow: u8("range_low"),
    rangeHigh: u8("range_high"), drumNote: u8("drum_note"), instrument: u16("instrument"),
  };
}

function extraColumns(m: PointsManifest, files: PointsFiles): Map<string, TypedColumn> {
  const named = new Set<string>(NAMED_COLUMNS);
  const extra = new Map<string, TypedColumn>();
  for (const [name, col] of Object.entries(m.columns) as [string, BinaryFile][]) {
    if (!named.has(name)) extra.set(name, typedView(fileOf(files, col.file), col.dtype, m.n, `points column ${name} (${col.file})`));
  }
  return extra;
}

function mapsOf(m: PointsManifest, files: PointsFiles): Map<string, PointMap> {
  const maps = new Map<string, PointMap>();
  for (const [id, meta] of Object.entries(m.maps) as [string, MapCoords][]) {
    const coords = typedViewOf(fileOf(files, meta.file), "float32", m.n * meta.dims, `points map ${id} (${meta.file})`);
    maps.set(id, { id, meta, coords });
  }
  return maps;
}

/** Decodes an already-fetched points table. Pure: no I/O. */
export function decodePoints(json: unknown, files: PointsFiles): PointsTable {
  const manifest = validatePointsManifest(json);
  const columns = namedColumns(manifest, files);
  const strings = checkStringTables(files.strings, manifest.n);
  checkPointRows(columns, strings);
  return {
    manifest, n: manifest.n, columns, strings,
    extra: extraColumns(manifest, files),
    maps: mapsOf(manifest, files),
    pointIndex: pointIndex(strings.pointId, "points strings.point_id"),
    info: pointInfos(columns),
  };
}

/** Every binary file a manifest names (columns and maps), deduplicated. */
export function binaryPaths(m: PointsManifest): string[] {
  const columns = Object.values(m.columns) as BinaryFile[];
  const maps = Object.values(m.maps) as MapCoords[];
  return [...new Set([...columns.map((c) => c.file), ...maps.map((map) => map.file)])];
}

/** Fetches points.json at `url` and every file it names, in parallel, then decodes them. */
export async function loadPoints(url: string, opts: FetchOptions = {}): Promise<PointsTable> {
  const json = await fetchJson(url, opts);
  const manifest = validatePointsManifest(json);
  const paths = binaryPaths(manifest);
  const [buffers, raw] = await fetchAll(opts, (o) => [
    Promise.all(paths.map((p) => fetchBytes(resolveUrl(p, url), o))),
    Promise.all(STRING_TABLES.map((k) => fetchJson(resolveUrl(manifest.strings[k], url), o))),
  ] as const);
  const binary = new Map(paths.map((p, i) => [p, buffers[i] as ArrayBuffer]));
  const strings = Object.fromEntries(STRING_TABLES.map((k, i) => [k, raw[i]])) as unknown as RawStringTables;
  return decodePoints(json, { binary, strings });
}

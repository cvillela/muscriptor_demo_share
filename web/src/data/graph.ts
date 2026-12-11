// GraphManifest -> the buffers the navigation engine's Graph takes (engine/navigation/graph.ts), with every file's dtype
// and byte length checked against n and nnz. Graph itself checks the CSR structure.
import type { GraphBuffers } from "../engine/navigation/graph";
import { typedViewOf } from "./binary";
import { ContractError } from "./contract-error";
import { type FetchOptions, fetchAll, fetchBytes, fetchJson, resolveUrl } from "./fetch";
import { checkSchema } from "./schema-check";
import type { GraphManifest } from "./types/graph";
import { graphSchema } from "./types/graph.schema";
import type { PointsManifest } from "./types/points";

export interface LoadedGraph {
  readonly manifest: GraphManifest;
  readonly buffers: GraphBuffers;
}

function checkCounts(m: GraphManifest): void {
  const fail = (message: string) => new ContractError(`graph.json: ${message}`);
  if (m.k0 > m.k) throw fail(`k0 (${m.k0}) must be <= k (${m.k})`);
  if (m.layers.length > 0 && !m.layers.includes(m.layer)) throw fail(`layers must include layer ${m.layer}`);
  if (m.nnz % 2 !== 0) throw fail(`nnz (${m.nnz}) must be even: each undirected edge is stored twice`);
  const low = m.n * Math.min(m.k, m.n - 1);
  const high = 2 * m.n * m.k;
  if (m.nnz < low || m.nnz > high) throw fail(`nnz (${m.nnz}) must lie in [${low}, ${high}] for a symmetrised kNN graph`);
}

/** Validates a parsed graph.json. */
export function validateGraphManifest(json: unknown): GraphManifest {
  const manifest = checkSchema<GraphManifest>(json, graphSchema, "graph.json");
  checkCounts(manifest);
  return manifest;
}

/** A graph belongs to a points table: same n, and the same export when the graph has an export_id. */
export function checkGraphMatchesPoints(graph: GraphManifest, points: PointsManifest): void {
  if (graph.n !== points.n) throw new ContractError(`graph.json has n = ${graph.n}, points.json has n = ${points.n}`);
  if (graph.export_id !== null && graph.export_id !== points.export_id) {
    throw new ContractError(`graph.json is from export "${graph.export_id}", points.json from "${points.export_id}"`);
  }
}

/** Checks the four files' dtypes and lengths and returns them as Graph's buffers. Pure: no I/O. */
export function decodeGraph(json: unknown, files: GraphBuffers): LoadedGraph {
  const manifest = validateGraphManifest(json);
  const { n, nnz, files: names } = manifest;
  typedViewOf(files.offsets, "int32", n + 1, `graph offsets (${names.offsets})`);
  typedViewOf(files.indices, "int32", nnz, `graph indices (${names.indices})`);
  typedViewOf(files.dcos, "float32", nnz, `graph dcos (${names.dcos})`);
  typedViewOf(files.sigma, "float32", n, `graph sigma (${names.sigma})`);
  return { manifest, buffers: files };
}

/**
 * Fetches graph.json at `url` and its four files, in parallel. With `points`, also checks that the graph
 * belongs to that points table.
 */
export async function loadGraph(url: string, opts: FetchOptions = {}, points?: PointsManifest): Promise<LoadedGraph> {
  const json = await fetchJson(url, opts);
  const manifest = validateGraphManifest(json);
  if (points !== undefined) checkGraphMatchesPoints(manifest, points);
  const f = manifest.files;
  const get = (path: string, o: FetchOptions) => fetchBytes(resolveUrl(path, url), o);
  const [offsets, indices, dcos, sigma] = await fetchAll(opts, (o) =>
    [get(f.offsets, o), get(f.indices, o), get(f.dcos, o), get(f.sigma, o)] as const);
  return decodeGraph(json, { offsets, indices, dcos, sigma });
}

// Test-only: loads contracts/fixtures/navigation/ (golden.json + graph folders) with node:fs.
// Imported by golden.test.ts only; never by app code.

import { readFileSync } from "node:fs";
import { Graph, type GraphBuffers } from "./graph";
import { maskExcept, maskOnly, type Mask } from "./mask";

const FIXTURES = new URL("../../../../contracts/fixtures/navigation/", import.meta.url);

export type MaskSpec = null | { only: number[] } | { except: number[] };
export type PathOut = null | { path: number[]; cost: number; capped: boolean };

export interface BidirCase { start: number; goal: number; allowed: MaskSpec; max_expansions?: number; result: PathOut }
export interface ExactCase { start: number; goal: number; points: number; allowed: MaskSpec; result: PathOut }
export interface TransitionCase { current: number; target: MaskSpec; result: PathOut }
export interface BallCase {
  seeds: number[]; count: number | null; max_cost: number | null; allowed: MaskSpec; result: [number, number][];
}
export interface WalkCase {
  start: number; temperature: number; memory: number; k_walk: number; seed: number; steps: number;
  allowed: MaskSpec; label?: string; result: [number, string][];
}

export interface CaseSet {
  graph_dir: string;
  bidir: BidirCase[];
  exact: ExactCase[];
  walk: WalkCase[];
  transition: TransitionCase[];
  ball: BallCase[];
}

export interface Golden extends CaseSet {
  step_cap: number;
  max_expansions: number;
  edge_costs_first_64: (number | null)[];
  rng: { seed: number; u32: number[]; random: number[] }[];
  ties: CaseSet;
}

function fileBuffer(url: URL): ArrayBuffer {
  const buf = readFileSync(url);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

export function loadGolden(): Golden {
  return JSON.parse(readFileSync(new URL("golden.json", FIXTURES), "utf-8")) as Golden;
}

export function loadGraph(dir: string): Graph {
  const folder = new URL(`${dir}/`, FIXTURES);
  const meta = JSON.parse(readFileSync(new URL("graph.json", folder), "utf-8")) as {
    n: number; nnz: number; files: Record<keyof GraphBuffers, string>;
  };
  const buffers: GraphBuffers = {
    offsets: fileBuffer(new URL(meta.files.offsets, folder)),
    indices: fileBuffer(new URL(meta.files.indices, folder)),
    dcos: fileBuffer(new URL(meta.files.dcos, folder)),
    sigma: fileBuffer(new URL(meta.files.sigma, folder)),
  };
  const graph = new Graph(buffers);
  if (graph.n !== meta.n || graph.nnz !== meta.nnz) throw new Error(`${dir}: sizes do not match graph.json`);
  return graph;
}

export function maskFromSpec(spec: MaskSpec, n: number): Mask | null {
  if (spec === null) return null;
  return "only" in spec ? maskOnly(n, spec.only) : maskExcept(n, spec.except);
}

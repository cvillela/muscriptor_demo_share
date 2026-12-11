// The walk, mirroring pipeline/navigation/walk.py (SPEC.md, "Walk"): a stateful iterator yielding
// (node, kind). Tabu memory = the last M nodes with repeats; the local step looks at the first kWalk row
// entries and widens to the whole row when none is open; a softmax over raw dcos picks (T = 0: greedy, no
// draw); no open neighbour → escape along the nearest path to a node that has one; no such node → stuck.
// advance() allocates nothing on local steps (scratch sized by the graph's longest row).

import { invalid } from "./errors";
import type { Graph } from "./graph";
import type { Mask } from "./mask";
import { nearest } from "./reach";
import { Mulberry32 } from "./rng";
import { MAX_EXPANSIONS, type Workspace } from "./workspace";

export const WalkKind = { start: 0, walk: 1, escape: 2, stuck: 3 } as const;
export type WalkKind = (typeof WalkKind)[keyof typeof WalkKind];
export const WALK_KIND_NAMES = ["start", "walk", "escape", "stuck"] as const;

export interface WalkOptions {
  start: number;
  allowed?: Mask | null;
  kWalk?: number;
  memory?: number;
  temperature?: number;
  seed?: number;
  maxExpansions?: number;
}

/** The last `size` visited nodes, repeats counted (a node stays in memory while any copy remains). */
class Memory {
  private readonly ring: Int32Array;
  private readonly counts: Int32Array;
  private head = 0;
  private length = 0;

  constructor(size: number, n: number) {
    this.ring = new Int32Array(Math.max(0, size));
    this.counts = new Int32Array(size > 0 ? n : 0);
  }

  push(node: number): void {
    const size = this.ring.length;
    if (size === 0) return;
    if (this.length === size) {
      const old = this.ring[this.head] as number;
      this.counts[old] = (this.counts[old] as number) - 1;
      this.ring[this.head] = node;
      this.head = (this.head + 1) % size;
    } else {
      this.ring[(this.head + this.length) % size] = node;
      this.length++;
    }
    this.counts[node] = (this.counts[node] as number) + 1;
  }

  has(node: number): boolean {
    return this.ring.length > 0 && (this.counts[node] as number) > 0;
  }
}

/** Softmax pick over d[0..count): T > 0 always draws once; scalar exp, sequential sum, cumulative scan. */
export function softmaxPick(d: Float64Array, count: number, temperature: number, rng: Mulberry32,
  weights: Float64Array): number {
  if (temperature === 0.0) return 0;
  let dmin = d[0] as number;
  for (let i = 1; i < count; i++) if ((d[i] as number) < dmin) dmin = d[i] as number;
  let total = 0.0;
  for (let i = 0; i < count; i++) {
    const w = Math.exp(-((d[i] as number) - dmin) / temperature);
    weights[i] = w;
    total += w;
  }
  const r = rng.random();
  let c = 0.0;
  for (let i = 0; i < count; i++) {
    c += (weights[i] as number) / total;
    if (r <= c) return i;
  }
  return count - 1;
}

export class Walker {
  node = -1;
  kind: WalkKind = WalkKind.start;
  done = false;
  private readonly graph: Graph;
  private readonly allowed: Mask | null;
  private readonly kWalk: number;
  private readonly temperature: number;
  private readonly maxExpansions: number;
  private readonly rng: Mulberry32;
  private readonly memory: Memory;
  private readonly cand: Int32Array;
  private readonly dist: Float64Array;
  private readonly weights: Float64Array;
  private escape: Int32Array | null = null;
  private escapeAt = 0;
  private started = false;

  constructor(private readonly ws: Workspace, options: WalkOptions) {
    const temperature = options.temperature ?? 0.0;
    if (!(temperature >= 0.0)) throw invalid("temperature must be >= 0");
    this.graph = ws.graph;
    this.allowed = options.allowed ?? null;
    this.kWalk = options.kWalk ?? 32;
    this.temperature = temperature;
    this.maxExpansions = options.maxExpansions ?? MAX_EXPANSIONS;
    this.rng = new Mulberry32(options.seed ?? 0);
    this.memory = new Memory(options.memory ?? 8, this.graph.n);
    const deg = Math.max(1, this.graph.maxDegree);
    this.cand = new Int32Array(deg);
    this.dist = new Float64Array(deg);
    this.weights = new Float64Array(deg);
    this.node = options.start;
  }

  /** Moves to the next item and sets node/kind; false once the walk has ended (after "stuck"). */
  advance(): boolean {
    if (this.done) return false;
    if (!this.started) {
      this.started = true;
      this.emit(this.node, WalkKind.start);
    } else if (this.escape !== null) {
      this.emitEscape();
    } else if (!this.localStep()) {
      this.startEscape();
    }
    return true;
  }

  /** Writes up to `count` items into the arrays; returns how many were written. */
  take(count: number, nodes: Int32Array, kinds: Uint8Array): number {
    let i = 0;
    while (i < count && this.advance()) {
      nodes[i] = this.node;
      kinds[i] = this.kind;
      i++;
    }
    return i;
  }

  private emit(node: number, kind: WalkKind): void {
    this.node = node;
    this.kind = kind;
    if (kind !== WalkKind.stuck) this.memory.push(node);
  }

  private open(v: number, from: number): boolean {
    return (this.allowed === null || this.allowed[v] !== 0) && !this.memory.has(v) && v !== from;
  }

  private gather(u: number, lo: number, hi: number): number {
    const { indices, dcos } = this.graph;
    let count = 0;
    for (let j = lo; j < hi; j++) {
      const v = indices[j] as number;
      if (!this.open(v, u)) continue;
      this.cand[count] = v;
      this.dist[count] = dcos[j] as number;
      count++;
    }
    return count;
  }

  private localStep(): boolean {
    const u = this.node;
    const lo = this.graph.rowStart(u);
    const hi = this.graph.rowEnd(u);
    let count = this.gather(u, lo, Math.min(lo + this.kWalk, hi));
    if (count === 0) count = this.gather(u, lo, hi);
    if (count === 0) return false;
    const i = softmaxPick(this.dist, count, this.temperature, this.rng, this.weights);
    this.emit(this.cand[i] as number, WalkKind.walk);
    return true;
  }

  private hasOpenNeighbour(v: number): boolean {
    const { indices } = this.graph;
    const end = this.graph.rowEnd(v);
    for (let j = this.graph.rowStart(v); j < end; j++) if (this.open(indices[j] as number, v)) return true;
    return false;
  }

  private startEscape(): void {
    const target = (v: number): boolean => !this.memory.has(v) && this.hasOpenNeighbour(v);
    const esc = nearest(this.ws, this.node, target, this.allowed, this.maxExpansions);
    if (esc === null) {
      this.emit(this.node, WalkKind.stuck);
      this.done = true;
      return;
    }
    this.escape = esc.path;
    this.escapeAt = 1;
    this.emitEscape();
  }

  private emitEscape(): void {
    const path = this.escape as Int32Array;
    this.emit(path[this.escapeAt++] as number, WalkKind.escape);
    if (this.escapeAt >= path.length) this.escape = null;
  }
}

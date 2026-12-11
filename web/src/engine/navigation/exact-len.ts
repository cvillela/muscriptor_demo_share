// A→B in exactly P points: layered Dijkstra over (node, step) states, mirroring
// pipeline/navigation/exact_len.py (SPEC.md, "Exact length"). Heap order (cost, node, step); a state is
// slot step * n + node in the workspace's n × P scratch (16·n·P bytes). No pruning; no u → u edges;
// intermediate nodes must be allowed (start and goal always are); the cap is checked after each expansion.
//
// One per-request early exit, which cannot change a result: if a BFS over the same edges and nodes
// cannot reach the goal within P - 1 hops, no walk of exactly P - 1 hops exists, so the reference returns
// None too (heap exhausted or capped). Individual states are never pruned.

import { NavError, invalid } from "./errors";
import type { MinHeap } from "./heap";
import type { Mask } from "./mask";
import type { SearchState } from "./search-state";
import { MAX_EXPANSIONS, type PathResult, type Workspace } from "./workspace";

/** Largest P served by default: 16·n·P bytes of scratch (about 61 MB for n = 30,000). */
export const MAX_POINTS_DEFAULT = 128;

function relax(ws: Workspace, ok: (v: number) => boolean, st: SearchState, heap: MinHeap,
  u: number, step: number, gu: number): void {
  const { n, offsets, indices } = ws.graph;
  const cost = ws.cost;
  const next = step + 1;
  const parentSlot = step * n + u;
  const end = offsets[u + 1] as number;
  for (let j = offsets[u] as number; j < end; j++) {
    const v = indices[j] as number;
    const c = cost[j] as number;
    const slot = next * n + v;
    if (c === Infinity || v === u || st.closed(slot) || !ok(v)) continue;
    const ng = gu + c;
    if (ng < st.g(slot)) {
      st.set(slot, ng, parentSlot);
      heap.push(ng, v, next);
    }
  }
}

/** BFS from start over non-rejected edges into allowed nodes: is the goal within maxHops hops? */
function goalWithinHops(ws: Workspace, ok: (v: number) => boolean, start: number, goal: number,
  maxHops: number): boolean {
  const { offsets, indices } = ws.graph;
  const cost = ws.cost;
  const seen = ws.bwd; // free during an exact-length search; dist holds the hop count
  const queue = ws.queue;
  seen.reset();
  seen.set(start, 0, -1);
  queue[0] = start;
  for (let head = 0, tail = 1; head < tail; head++) {
    const u = queue[head] as number;
    if (u === goal) return true;
    const hops = seen.dist[u] as number;
    if (hops >= maxHops) continue;
    const end = offsets[u + 1] as number;
    for (let j = offsets[u] as number; j < end; j++) {
      const v = indices[j] as number;
      if (cost[j] === Infinity || seen.labelled(v) || !ok(v)) continue;
      seen.set(v, hops + 1, u);
      queue[tail++] = v;
    }
  }
  return false;
}

function tracePath(st: SearchState, n: number, goalSlot: number, points: number): Int32Array {
  const path = new Int32Array(points);
  let slot = goalSlot;
  for (let i = points - 1; i >= 0; i--) {
    path[i] = slot % n;
    slot = st.parent[slot] as number;
  }
  return path;
}

function search(ws: Workspace, ok: (v: number) => boolean, start: number, goal: number, points: number,
  maxExpansions: number): PathResult | null {
  const n = ws.graph.n;
  const last = points - 1;
  const st = ws.exact(points);
  const heap = ws.heapA;
  heap.clear();
  st.set(start, 0.0, -1);
  heap.push(0.0, start, 0);
  let expansions = 0;
  let found: PathResult | null = null;
  while (heap.size > 0) {
    const gu = heap.peekKey();
    const u = heap.peekNode();
    const step = heap.peekStep();
    heap.pop();
    const slot = step * n + u;
    if (st.closed(slot)) continue;
    st.close(slot);
    expansions++;
    if (u === goal && step === last) {
      found = { path: tracePath(st, n, slot, points), cost: gu, capped: false };
      break;
    }
    if (step < last) relax(ws, ok, st, heap, u, step, gu);
    if (expansions >= maxExpansions) break;
  }
  ws.lastExpansions = expansions;
  return found;
}

export function exactPath(ws: Workspace, start: number, goal: number, points: number,
  allowed: Mask | null = null, maxExpansions = MAX_EXPANSIONS,
  maxPoints = MAX_POINTS_DEFAULT): PathResult | null {
  if (!Number.isInteger(points) || points < 2) throw invalid("points must be an integer >= 2 (start and goal)");
  if (points > maxPoints) {
    throw new NavError("too-many-points", `points = ${points} is above maxPoints = ${maxPoints} ` +
      `(exact-length scratch is 16·n·P bytes)`);
  }
  const ok = (v: number): boolean => allowed === null || allowed[v] !== 0 || v === start || v === goal;
  if (!goalWithinHops(ws, ok, start, goal, points - 1)) {
    ws.lastExpansions = 0;
    return null;
  }
  return search(ws, ok, start, goal, points, maxExpansions);
}

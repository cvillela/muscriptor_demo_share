// Single- and multi-source Dijkstra, mirroring pipeline/navigation/reach.py (SPEC.md, "Reach" and
// "Geodesic ball"): heap order (g, node), strict relaxation, rows in stored order, rejected edges skipped,
// a popped node already closed is dropped.

import { invalid } from "./errors";
import type { Mask } from "./mask";
import { walkBack } from "./search-state";
import { MAX_EXPANSIONS, type PathResult, pathResult, type Workspace } from "./workspace";

export interface Ball {
  nodes: Int32Array;
  costs: Float64Array;
}

/** Relaxes u's row from the forward state into heapA; `ok(v)` gates which nodes may be pushed. */
function relaxRow(ws: Workspace, u: number, gu: number, ok: (v: number) => boolean): void {
  const { offsets, indices } = ws.graph;
  const st = ws.fwd;
  const cost = ws.cost;
  const end = offsets[u + 1] as number;
  for (let j = offsets[u] as number; j < end; j++) {
    const v = indices[j] as number;
    const c = cost[j] as number;
    if (c === Infinity || st.closed(v) || !ok(v)) continue;
    const ng = gu + c;
    if (ng < st.g(v)) {
      st.set(v, ng, u);
      ws.heapA.push(ng, v);
    }
  }
}

/** The nearest node u != source with isTarget(u), reached through allowed nodes only; null if none. */
export function nearest(ws: Workspace, source: number, isTarget: (v: number) => boolean,
  allowed: Mask | null = null, maxExpansions = MAX_EXPANSIONS): PathResult | null {
  const ok = (v: number): boolean => allowed === null || allowed[v] !== 0 || v === source;
  const st = ws.fwd;
  const heap = ws.heapA;
  st.reset();
  heap.clear();
  st.set(source, 0.0, -1);
  heap.push(0.0, source);
  let expansions = 0;
  let found: PathResult | null = null;
  while (heap.size > 0) {
    const gu = heap.peekKey();
    const u = heap.peekNode();
    heap.pop();
    if (st.closed(u)) continue;
    st.close(u);
    expansions++;
    if (u !== source && isTarget(u)) {
      found = pathResult(walkBack(st, u), gu);
      break;
    }
    relaxRow(ws, u, gu, ok);
    if (expansions >= maxExpansions) break;
  }
  ws.lastExpansions = expansions;
  return found;
}

/** Multi-source ball in pop order, seeds included: stops before a node with g > maxCost, or at count. */
export function geodesicBall(ws: Workspace, seeds: Iterable<number>, maxCost: number | null,
  count: number | null, allowed: Mask | null = null): Ball {
  if (maxCost === null && count === null) throw invalid("give maxCost, count or both");
  const sorted = Array.from(new Set(seeds)).sort((a, b) => a - b);
  const ok = (v: number): boolean => allowed === null || allowed[v] !== 0;
  const st = ws.fwd;
  const heap = ws.heapA;
  st.reset();
  heap.clear();
  for (const s of sorted) {
    st.set(s, 0.0, -1);
    heap.push(0.0, s);
  }
  const nodes: number[] = [];
  const costs: number[] = [];
  while (heap.size > 0) {
    const gu = heap.peekKey();
    const u = heap.peekNode();
    heap.pop();
    if (st.closed(u)) continue;
    if (maxCost !== null && gu > maxCost) break;
    st.close(u);
    nodes.push(u);
    costs.push(gu);
    if (count !== null && nodes.length >= count) break;
    relaxRow(ws, u, gu, ok);
  }
  ws.lastExpansions = nodes.length;
  return { nodes: Int32Array.from(nodes), costs: Float64Array.from(costs) };
}

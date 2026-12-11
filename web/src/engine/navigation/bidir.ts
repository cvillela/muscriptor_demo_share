// A→B: bidirectional Dijkstra, mirroring pipeline/navigation/bidir.py (SPEC.md, "A to B"). Heaps pop by
// (g, node); clean peek before reading a top (empty top = +inf); stop when both heaps are empty or when mu
// is finite and top_f + top_b >= mu; ties go forward; strict relaxation; mu updated only on a successful
// relaxation; capped at max_expansions with the best path so far.

import type { MinHeap } from "./heap";
import type { Mask } from "./mask";
import { type SearchState, walkBack } from "./search-state";
import { MAX_EXPANSIONS, type PathResult, pathResult, type Workspace } from "./workspace";

interface Meeting {
  mu: number;
  meet: number;
  capped: boolean;
}

function cleanTop(heap: MinHeap, state: SearchState): number {
  while (heap.size > 0 && state.closed(heap.peekNode())) heap.pop();
  return heap.size > 0 ? heap.peekKey() : Infinity;
}

function expand(ws: Workspace, ok: (v: number) => boolean, heap: MinHeap, side: SearchState,
  other: SearchState, m: Meeting): void {
  const gu = heap.peekKey();
  const u = heap.peekNode();
  heap.pop();
  side.close(u);
  const { offsets, indices } = ws.graph;
  const cost = ws.cost;
  const end = offsets[u + 1] as number;
  for (let j = offsets[u] as number; j < end; j++) {
    const v = indices[j] as number;
    const c = cost[j] as number;
    if (c === Infinity || side.closed(v) || !ok(v)) continue;
    const ng = gu + c;
    if (ng < side.g(v)) {
      side.set(v, ng, u);
      heap.push(ng, v);
      if (other.labelled(v)) {
        const cand = ng + other.g(v);
        if (cand < m.mu) {
          m.mu = cand;
          m.meet = v;
        }
      }
    }
  }
}

function search(ws: Workspace, start: number, goal: number, allowed: Mask | null, maxExpansions: number): Meeting {
  const ok = (v: number): boolean => allowed === null || allowed[v] !== 0 || v === start || v === goal;
  const { fwd, bwd, heapA, heapB } = ws;
  const m: Meeting = { mu: Infinity, meet: -1, capped: false };
  let expansions = 0;
  for (;;) {
    const tf = cleanTop(heapA, fwd);
    const tb = cleanTop(heapB, bwd);
    if ((tf === Infinity && tb === Infinity) || (m.mu < Infinity && tf + tb >= m.mu)) break;
    if (tf <= tb) expand(ws, ok, heapA, fwd, bwd, m);
    else expand(ws, ok, heapB, bwd, fwd, m);
    expansions++;
    if (expansions >= maxExpansions) {
      m.capped = true;
      break;
    }
  }
  ws.lastExpansions = expansions;
  return m;
}

export function shortestPath(ws: Workspace, start: number, goal: number, allowed: Mask | null = null,
  maxExpansions = MAX_EXPANSIONS): PathResult | null {
  if (start === goal) {
    ws.lastExpansions = 0;
    return pathResult([start], 0.0);
  }
  const { fwd, bwd, heapA, heapB } = ws;
  fwd.reset();
  bwd.reset();
  heapA.clear();
  heapB.clear();
  fwd.set(start, 0.0, -1);
  bwd.set(goal, 0.0, -1);
  heapA.push(0.0, start);
  heapB.push(0.0, goal);
  const m = search(ws, start, goal, allowed, maxExpansions);
  if (m.mu === Infinity) return null;
  const back = walkBack(bwd, m.meet).reverse();
  return pathResult(walkBack(fwd, m.meet).concat(back.slice(1)), m.mu, m.capped);
}

// Speed on a synthetic 30,000-node, k = 64 graph (seeded). Thresholds are soft: a miss logs a warning and
// fails only past HARD_FACTOR × the threshold, so noisy CI timing cannot flake the suite. The numbers are
// logged for the PR.

import { beforeAll, describe, expect, it } from "vitest";
import { shortestPath } from "./bidir";
import { exactPath, MAX_POINTS_DEFAULT } from "./exact-len";
import { Graph } from "./graph";
import { geometricGraph, nearestPoint } from "./perf-graph";
import { Mulberry32 } from "./rng";
import { Walker } from "./walk";
import { MAX_EXPANSIONS, Workspace } from "./workspace";

const N = 30_000;
const K = 64;
const SEED = 2026;
const HARD_FACTOR = 5;
const EARLY_EXIT_POINTS = 32;

let ws: Workspace;

function soft(label: string, ms: number, limit: number): void {
  console.log(`[perf] ${label}: ${ms.toFixed(2)} ms (soft limit ${limit} ms)`);
  if (ms > limit) console.warn(`[perf] ${label} is over its soft limit`);
  expect(ms).toBeLessThan(limit * HARD_FACTOR);
}

beforeAll(() => {
  const t0 = performance.now();
  const graph = new Graph(geometricGraph(N, K, SEED));
  ws = new Workspace(graph);
  console.log(`[perf] graph: n=${graph.n} nnz=${graph.nnz} maxDegree=${graph.maxDegree}, built in ` +
    `${(performance.now() - t0).toFixed(0)} ms`);
}, 60_000);

function timeAToB(): void {
  const rng = new Mulberry32(7);
  const pick = (): number => Math.floor(rng.random() * N);
  for (let i = 0; i < 3; i++) shortestPath(ws, pick(), pick()); // warm-up
  let total = 0;
  let worst = 0;
  let found = 0;
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    const res = shortestPath(ws, pick(), pick());
    const ms = performance.now() - t0;
    total += ms;
    worst = Math.max(worst, ms);
    if (res !== null) found++;
  }
  console.log(`[perf] A→B worst of 20: ${worst.toFixed(2)} ms; ${found}/20 paths found`);
  soft("A→B average of 20", total / 20, 50);
}

describe("navigation perf (30,000 nodes, k = 64)", () => {
  it("A→B averages under 50 ms over 20 random pairs", timeAToB);

  it("1,000 walk steps take under 50 ms", () => {
    const warm = new Walker(ws, { start: 1, temperature: 0.05, memory: 8, seed: 2 });
    for (let i = 0; i < 200; i++) warm.advance();
    const walker = new Walker(ws, { start: 0, temperature: 0.05, memory: 8, seed: 1 });
    const nodes = new Int32Array(1001);
    const kinds = new Uint8Array(1001);
    const t0 = performance.now();
    const got = walker.take(1001, nodes, kinds);
    soft("1,000 walk steps (T = 0.05, memory 8)", performance.now() - t0, 50);
    expect(got).toBe(1001);
  });

  it("returns at once when no walk of P - 1 hops exists (BFS early exit)", () => {
    const start = nearestPoint(N, SEED, 0, 0);
    const goal = nearestPoint(N, SEED, 1, 1);
    exactPath(ws, start, nearestPoint(N, SEED, 0.05, 0.05), 6); // warm-up
    const t0 = performance.now();
    const res = exactPath(ws, start, goal, EARLY_EXIT_POINTS);
    const ms = performance.now() - t0;
    console.log(`[perf] exact length P=${EARLY_EXIT_POINTS}, corner to corner (unreachable in P-1 hops): ` +
      `${ms.toFixed(1)} ms, ${ws.lastExpansions} expansions`);
    expect(res).toBeNull();
    expect(ws.lastExpansions).toBe(0);
  });

  it("reports the exact-length worst case (P = maxPoints, runs to the expansion cap)", () => {
    const start = nearestPoint(N, SEED, 0, 0);
    const goal = nearestPoint(N, SEED, 1, 1);
    const t0 = performance.now();
    const res = exactPath(ws, start, goal, MAX_POINTS_DEFAULT);
    const ms = performance.now() - t0;
    console.log(`[perf] exact length P=${MAX_POINTS_DEFAULT}, corner to corner: ${ms.toFixed(1)} ms, ` +
      `${ws.lastExpansions} expansions, heap capacity ${ws.heapA.capacity}, ` +
      `scratch ${((16 * N * MAX_POINTS_DEFAULT) / 2 ** 20).toFixed(0)} MiB`);
    expect(res).toBeNull();
    expect(ws.lastExpansions).toBe(MAX_EXPANSIONS);
  });

  it("reports a typical exact-length search", () => {
    const start = nearestPoint(N, SEED, 0.3, 0.3);
    const goal = nearestPoint(N, SEED, 0.45, 0.4);
    const t0 = performance.now();
    const res = exactPath(ws, start, goal, 16);
    const ms = performance.now() - t0;
    console.log(`[perf] exact length P=16, nearby pair: ${ms.toFixed(1)} ms, ${ws.lastExpansions} expansions`);
    expect(res?.path.length).toBe(16);
  });
});

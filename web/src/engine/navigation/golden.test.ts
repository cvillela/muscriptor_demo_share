// Golden tests: the TS port must reproduce the Python reference on contracts/fixtures/navigation/
// exactly: identical node sequences, costs equal bit for bit (Object.is, no tolerance), capped flags and
// PRNG vectors.

import { describe, expect, it } from "vitest";
import { shortestPath } from "./bidir";
import { edgeCost } from "./cost";
import { exactPath } from "./exact-len";
import { type CaseSet, loadGolden, loadGraph, maskFromSpec, type PathOut } from "./golden-fixture";
import { geodesicBall } from "./reach";
import { Mulberry32 } from "./rng";
import { transition } from "./transition";
import { WALK_KIND_NAMES, Walker } from "./walk";
import { type PathResult, Workspace } from "./workspace";

const golden = loadGolden();

function asOut(res: PathResult | null): PathOut {
  return res === null ? null : { path: Array.from(res.path), cost: res.cost, capped: res.capped };
}

function expectPath(got: PathResult | null, want: PathOut): void {
  const out = asOut(got);
  expect(out).toEqual(want);
  if (out !== null && want !== null) expect(Object.is(out.cost, want.cost)).toBe(true);
}

function runWalk(ws: Workspace, c: CaseSet["walk"][number]): [number, string][] {
  const walker = new Walker(ws, {
    start: c.start, allowed: maskFromSpec(c.allowed, ws.graph.n), kWalk: c.k_walk, memory: c.memory,
    temperature: c.temperature, seed: c.seed,
  });
  const out: [number, string][] = [];
  while (out.length <= c.steps && walker.advance()) out.push([walker.node, WALK_KIND_NAMES[walker.kind]]);
  return out;
}

function caseSuite(name: string, set: CaseSet): void {
  describe(name, () => {
    const ws = new Workspace(loadGraph(set.graph_dir), golden.step_cap);
    const n = ws.graph.n;
    it.each(set.bidir.map((c, i) => [i, c] as const))("bidir %i", (_i, c) => {
      expectPath(shortestPath(ws, c.start, c.goal, maskFromSpec(c.allowed, n),
        c.max_expansions ?? golden.max_expansions), c.result);
    });
    it.each(set.exact.map((c, i) => [i, c] as const))("exact %i", (_i, c) => {
      expectPath(exactPath(ws, c.start, c.goal, c.points, maskFromSpec(c.allowed, n)), c.result);
    });
    it.each(set.transition.map((c, i) => [i, c] as const))("transition %i", (_i, c) => {
      const target = maskFromSpec(c.target, n);
      if (target === null) throw new Error("transition target must be a mask");
      expectPath(transition(ws, c.current, target), c.result);
    });
    it.each(set.ball.map((c, i) => [i, c] as const))("ball %i", (_i, c) => {
      const ball = geodesicBall(ws, c.seeds, c.max_cost, c.count, maskFromSpec(c.allowed, n));
      const got = Array.from(ball.nodes, (v, k) => [v, ball.costs[k] as number]);
      expect(got).toEqual(c.result);
      got.forEach(([, g], k) => expect(Object.is(g, c.result[k]?.[1])).toBe(true));
    });
    it.each(set.walk.map((c, i) => [i, c] as const))("walk %i", (_i, c) => {
      expect(runWalk(ws, c)).toEqual(c.result);
    });
  });
}

caseSuite("golden: ring of clusters", golden);
caseSuite("golden: ties", golden.ties);

describe("golden: edge costs and PRNG", () => {
  it("reproduces the first 64 CSR edge costs bit for bit", () => {
    const g = loadGraph(golden.graph_dir);
    const got: (number | null)[] = [];
    for (let u = 0; got.length < 64 && u < g.n; u++) {
      for (let j = g.rowStart(u); j < g.rowEnd(u) && got.length < 64; j++) {
        const c = edgeCost(g.dcos[j] as number, g.sigma[u] as number, g.sigma[g.indices[j] as number] as number,
          golden.step_cap);
        got.push(c === Infinity ? null : c);
      }
    }
    expect(got).toEqual(golden.edge_costs_first_64);
    // The table the searches read holds exactly the same values.
    const table = new Workspace(g, golden.step_cap).cost;
    expect(Array.from(table.subarray(0, 64), (c) => (c === Infinity ? null : c))).toEqual(golden.edge_costs_first_64);
    got.forEach((c, j) => expect(Object.is(c ?? Infinity, table[j])).toBe(true));
  });

  it.each(golden.rng.map((c) => [c.seed, c] as const))("mulberry32 seed %i", (_s, c) => {
    const a = new Mulberry32(c.seed);
    const b = new Mulberry32(c.seed);
    expect(Array.from({ length: 10 }, () => a.nextU32())).toEqual(c.u32);
    const r = Array.from({ length: 10 }, () => b.random());
    r.forEach((x, k) => expect(Object.is(x, c.random[k])).toBe(true));
  });
});

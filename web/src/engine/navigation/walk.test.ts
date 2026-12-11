import { describe, expect, it } from "vitest";
import { loadGraph } from "./golden-fixture";
import { maskOnly } from "./mask";
import { Mulberry32 } from "./rng";
import { softmaxPick, WalkKind, Walker } from "./walk";
import { Workspace } from "./workspace";

const ws = new Workspace(loadGraph("graph"));

describe("softmaxPick", () => {
  it("is greedy without a draw at T = 0, and draws exactly once at T > 0", () => {
    const d = new Float64Array([0.1, 0.2]);
    const w = new Float64Array(2);
    const rng = new Mulberry32(5);
    const ref = new Mulberry32(5);
    expect(softmaxPick(d, 2, 0, rng, w)).toBe(0);
    softmaxPick(d, 1, 0.5, rng, w); // one candidate still draws
    ref.random();
    expect(rng.random()).toBe(ref.random());
  });

  it("picks by the cumulative weights", () => {
    const d = new Float64Array([0.1, 0.1, 0.1, 0.1]);
    const w = new Float64Array(4);
    const fixed = { random: () => 0.6 } as Mulberry32;
    expect(softmaxPick(d, 4, 1, fixed, w)).toBe(2);
  });
});

describe("Walker", () => {
  it("rejects a negative temperature", () => {
    expect(() => new Walker(ws, { start: 0, temperature: -0.1 })).toThrow(/temperature/);
  });

  it("never revisits a node held in memory during local steps", () => {
    const walker = new Walker(ws, { start: 0, memory: 8, temperature: 0.05, seed: 9 });
    const seen: number[] = [];
    for (let i = 0; i < 300 && walker.advance(); i++) {
      if (walker.kind === WalkKind.walk) expect(seen.slice(-8)).not.toContain(walker.node);
      seen.push(walker.node);
    }
  });

  it("ends after a single stuck item", () => {
    const walker = new Walker(ws, { start: 0, allowed: maskOnly(ws.graph.n, [0]) });
    expect(walker.advance()).toBe(true);
    expect(walker.kind).toBe(WalkKind.start);
    expect(walker.advance()).toBe(true);
    expect([walker.node, walker.kind]).toEqual([0, WalkKind.stuck]);
    expect(walker.done).toBe(true);
    expect(walker.advance()).toBe(false);
  });

  it("take() fills caller arrays and stops at the end of the walk", () => {
    const walker = new Walker(ws, { start: 0, allowed: maskOnly(ws.graph.n, [0]) });
    const nodes = new Int32Array(10);
    const kinds = new Uint8Array(10);
    expect(walker.take(10, nodes, kinds)).toBe(2);
    expect(Array.from(kinds.subarray(0, 2))).toEqual([WalkKind.start, WalkKind.stuck]);
  });
});

// Re-voicing over the navigation engine's real searches and walks (worker-free Navigator) on the golden graph.
import { describe, expect, it } from "vitest";
import type { PointInfo } from "../audio/types";
import { shortestPath } from "../navigation/bidir";
import { exactPath } from "../navigation/exact-len";
import { loadGolden, loadGraph } from "../navigation/golden-fixture";
import { maskOnly } from "../navigation/mask";
import { transition } from "../navigation/transition";
import { Walker } from "../navigation/walk";
import { Workspace } from "../navigation/workspace";
import { LocalNav } from "./local-nav";
import { glideNodes, resample, selectionNodes } from "./paths";
import { Planner } from "./planner";
import { RevoicingResolver } from "./resolver";
import { transitionWalk } from "./transition";
import { unitMap } from "./units";
import { WalkFeeder } from "./walk-feed";

const golden = loadGolden();
const graph = loadGraph(golden.graph_dir);
const ws = new Workspace(graph, golden.step_cap);
const nav = new LocalNav(graph, golden.step_cap);
const seconds = unitMap({ kind: "seconds", seconds: 0.5 });

describe("paths on the golden graph", () => {
  it("returns the exact-length path when it exists within the glide limits", async () => {
    const c = golden.exact.find((e) => e.result !== null && e.allowed === null)!;
    const got = await glideNodes(nav, c.start, c.goal, c.points);
    expect([...got!]).toEqual(c.result!.path);
  });

  it("falls back to the resampled shortest path above maxPoints", async () => {
    const plain = shortestPath(ws, 0, 400, null)!;
    const got = (await glideNodes(nav, 0, 400, 90))!;
    expect([...got]).toEqual([...resample(plain.path, 90)]);
    expect([got[0], got[89]]).toEqual([0, 400]);
    expect(exactPath(ws, 0, 400, 12)).not.toBeNull(); // exists, but maxPoints 11 skips the exact search
    expect([...(await glideNodes(nav, 0, 400, 12, { maxPoints: 11 }))!]).toEqual([...resample(plain.path, 12)]);
  });

  it("chains a selection through its waypoints", async () => {
    const got = (await selectionNodes(nav, [0, 300, 500], 40))!;
    expect(got.length).toBe(40);
    expect(got[0]).toBe(0);
    expect(got[39]).toBe(500);
    expect([...got]).toContain(300);
  });
});

describe("walks and transitions on the golden graph", () => {
  it("fills the walk buffer with the walker's own sequence", async () => {
    const feeder = new WalkFeeder(nav, { batch: 16 });
    const params = { start: 5, temperature: 0.3, memory: 8, kWalk: 8, seed: 11 };
    const walk = await feeder.open(params, seconds, 0);
    await feeder.ensure(walk, 49);
    const walker = new Walker(ws, params);
    const want: number[] = [];
    while (want.length < walk.buffer.length && walker.advance()) want.push(walker.node);
    expect([...walk.buffer.nodes.subarray(0, walk.buffer.length)]).toEqual(want);
    feeder.close(walk);
  });

  it("transitions into a new mask along the navigation engine's transition path, then walks inside it", async () => {
    const clock = { t: -10, loop: null, songTime() { return this.t; } };
    const feeder = new WalkFeeder(nav, { batch: 16, clock, lead: 2 });
    const walk = await feeder.open({ start: 5, temperature: 0.2, seed: 3 }, seconds, 0);
    await feeder.ensure(walk, 30);
    clock.t = 3; // frozen: units 6-10 (0.5 s units), so the cut is unit 10
    const region = Array.from({ length: 40 }, (_, i) => 500 + i);
    const mask = maskOnly(graph.n, region);
    const from = walk.buffer.nodes[10]!;
    const expected = transition(ws, from, mask)!.path;
    expect(await transitionWalk(nav, feeder, walk, mask, { temperature: 0.2, seed: 3 })).toBe("transitioned");
    await feeder.ensure(walk, 60);
    const nodes = [...walk.buffer.nodes.subarray(0, walk.buffer.length)];
    expect(nodes.slice(10, 10 + expected.length)).toEqual([...expected]);
    for (const v of nodes.slice(10 + expected.length)) expect(mask[v]).toBe(1);
    feeder.close(walk);
  });

  it("plans every walk note of the next window once the walk is fed", async () => {
    const points: PointInfo[] = Array.from({ length: graph.n }, () =>
      ({ isDrum: false, rangeLow: 0, rangeHigh: 127, homePitch: 60 }));
    const notes = Array.from({ length: 80 }, (_, k) => ({ start: k * 0.25, end: k * 0.25 + 0.2, pitch: 60, track: 0 }));
    const feeder = new WalkFeeder(nav);
    const resolver = new RevoicingResolver();
    resolver.set(0, await feeder.open({ start: 42, temperature: 0.5, seed: 1 }, seconds, 0));
    const planner = new Planner({
      notes, channels: { channelsFor: () => [0] }, resolver, points, feeder,
      policy: { outOfRange: "skip", unknownRange: "assume-full" },
    });
    await planner.ensureWalks(0);
    const plan = planner.run(0);
    const planned = new Set(plan.points.subarray(0, plan.count));
    notes.filter((n) => n.start < 8).forEach((n, i) => expect(planned.has(resolver.pointFor(0, i, n.start))).toBe(true));
    expect(planned.size).toBeGreaterThan(4);
  });
});

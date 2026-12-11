// Scratch reuse: interleaved searches on one workspace give the same answers as fresh workspaces, and the
// exact-length scratch is regrown only when a request needs more states.

import { describe, expect, it } from "vitest";
import { shortestPath } from "./bidir";
import { exactPath } from "./exact-len";
import { loadGraph } from "./golden-fixture";
import { maskOnly } from "./mask";
import { geodesicBall, nearest } from "./reach";
import { Workspace } from "./workspace";

const graph = loadGraph("graph");

describe("Workspace reuse", () => {
  it("interleaved searches match fresh workspaces", () => {
    const shared = new Workspace(graph);
    const fresh = (): Workspace => new Workspace(graph);
    const allowed = maskOnly(graph.n, Array.from({ length: 300 }, (_, i) => i));
    for (const [s, g] of [[0, 300], [5, 100], [3, 250], [0, 300]] as const) {
      expect(shortestPath(shared, s, g, allowed)).toEqual(shortestPath(fresh(), s, g, allowed));
      expect(exactPath(shared, s, g, 6)).toEqual(exactPath(fresh(), s, g, 6));
      expect(nearest(shared, s, (v) => v >= 400)).toEqual(nearest(fresh(), s, (v) => v >= 400));
      expect(geodesicBall(shared, [s, g], null, 30)).toEqual(geodesicBall(fresh(), [s, g], null, 30));
    }
  });

  it("regrows the exact-length scratch only when needed", () => {
    const ws = new Workspace(graph);
    const a = ws.exact(8);
    expect(ws.exact(4)).toBe(a);
    expect(ws.exact(8)).toBe(a);
    const b = ws.exact(9);
    expect(b).not.toBe(a);
    expect(b.size).toBe(graph.n * 9);
  });

  it("rejects fewer than two points, and more than maxPoints with a typed error", () => {
    const ws = new Workspace(graph);
    expect(() => exactPath(ws, 0, 1, 1)).toThrow(/points/);
    expect(() => exactPath(ws, 0, 1, 129)).toThrow(expect.objectContaining({ code: "too-many-points" }));
    expect(() => exactPath(ws, 0, 1, 9, null, undefined, 8)).toThrow(expect.objectContaining({ code: "too-many-points" }));
  });

  it("exits early, without expanding, only when the goal is beyond P - 1 hops", () => {
    const ws = new Workspace(graph);
    expect(exactPath(ws, 0, 300, 3)).toBeNull(); // another cluster: more than 2 hops away
    expect(ws.lastExpansions).toBe(0);
    expect(exactPath(ws, 0, 600, 12)).toBeNull(); // the isolated far point
    expect(ws.lastExpansions).toBe(0);
    expect(exactPath(ws, 0, 50, 5)).not.toBeNull();
    expect(ws.lastExpansions).toBeGreaterThan(0);
  });
});

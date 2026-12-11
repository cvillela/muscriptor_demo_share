import { describe, expect, it } from "vitest";
import { NavError } from "../navigation/errors";
import { FakeNav, reply } from "./fake-nav";
import {
  GLIDE_MAX_EXPANSIONS, GLIDE_MAX_POINTS, glideNodes, pathAssignment, resample, selectionNodes, splitSteps,
} from "./paths";
import { unitMap } from "./units";

describe("resample", () => {
  it("holds nodes when the path is shorter than N", () => {
    expect([...resample([1, 2, 3], 7)]).toEqual([1, 1, 2, 2, 2, 3, 3]);
    expect([...resample([4], 3)]).toEqual([4, 4, 4]);
  });

  it("keeps both ends and evenly spaced nodes when the path is longer", () => {
    expect([...resample([0, 1, 2, 3, 4, 5, 6, 7, 8], 5)]).toEqual([0, 2, 4, 6, 8]);
    expect([...resample([0, 1, 2], 1)]).toEqual([2]);
  });
});

describe("glideNodes: exact path with glide limits, resampled fallback", () => {
  it("uses the exact-length path with the glide limits when it succeeds", async () => {
    const nav = new FakeNav();
    nav.exact = (a, b, points) => reply(Array.from({ length: points }, (_, i) => (i === points - 1 ? b : a + i)), 2);
    expect([...(await glideNodes(nav, 10, 50, 4))!]).toEqual([10, 11, 12, 50]);
    expect(nav.calls).toEqual([`exact 10 50 4 max=${GLIDE_MAX_POINTS} exp=${GLIDE_MAX_EXPANSIONS}`]);
  });

  it("falls back to the resampled shortest path when the exact search finds nothing", async () => {
    const nav = new FakeNav();
    nav.plain = () => reply([10, 20, 50], 3);
    expect([...(await glideNodes(nav, 10, 50, 6))!]).toEqual([10, 10, 20, 20, 50, 50]);
    expect(nav.calls).toEqual(["exact 10 50 6 max=64 exp=50000", "path 10 50"]);
  });

  it("falls back on a capped result and on too-many-points", async () => {
    const nav = new FakeNav();
    nav.exact = () => reply([1, 2], 1, true);
    nav.plain = () => reply([1, 9, 2], 2);
    expect([...(await glideNodes(nav, 1, 2, 3))!]).toEqual([1, 9, 2]);
    nav.exact = () => {
      throw new NavError("too-many-points", "x");
    };
    expect((await glideNodes(nav, 1, 2, 5, { maxPoints: 200 }))!.length).toBe(5);
  });

  it("skips the exact search above maxPoints and honours parameters", async () => {
    const nav = new FakeNav();
    nav.plain = () => reply([1, 2, 3, 4], 2);
    expect((await glideNodes(nav, 1, 4, 100))!.length).toBe(100);
    expect(nav.calls).toEqual(["path 1 4"]);
    await glideNodes(nav, 1, 4, 10, { maxPoints: 8, maxExpansions: 7 });
    await glideNodes(nav, 1, 4, 6, { maxPoints: 8, maxExpansions: 7 });
    expect(nav.calls.slice(1)).toEqual(["path 1 4", "exact 1 4 6 max=8 exp=7", "path 1 4"]);
  });

  it("returns null when the goal is unreachable and [goal] for one unit", async () => {
    const nav = new FakeNav();
    nav.plain = () => null;
    expect(await glideNodes(nav, 1, 2, 5)).toBeNull();
    expect([...(await glideNodes(nav, 1, 2, 1))!]).toEqual([2]);
    await expect(glideNodes(nav, 1, 2, 0)).rejects.toThrow(RangeError);
  });

  it("rethrows other navigation errors", async () => {
    const nav = new FakeNav();
    nav.exact = () => {
      throw new NavError("worker-failed", "gone");
    };
    await expect(glideNodes(nav, 1, 2, 5)).rejects.toThrow("gone");
  });
});

describe("selection paths", () => {
  it("splits units between legs in proportion to cost", () => {
    expect(splitSteps([1, 3], 8)).toEqual([2, 6]);
    expect(splitSteps([0, 0, 0], 3)).toEqual([1, 1, 1]);
    expect(splitSteps([1, 1, 1], 7)).toEqual([3, 2, 2]);
    expect(splitSteps([50, 1, 1], 3)).toEqual([1, 1, 1]);
    expect(splitSteps([100, 1], 3)).toEqual([2, 1]);
  });

  it("chains legs into exactly N nodes, sharing waypoints", async () => {
    const nav = new FakeNav();
    nav.plain = (a, b) => reply([a, b], b === 30 ? 1 : 3);
    const nodes = (await selectionNodes(nav, [10, 30, 70], 9))!;
    expect(nodes.length).toBe(9);
    expect([nodes[0], nodes[2], nodes[8]]).toEqual([10, 30, 70]); // 8 steps split 2 + 6
  });

  it("resamples the joined legs when there are more legs than steps, null when one is unreachable", async () => {
    const nav = new FakeNav();
    expect([...(await selectionNodes(nav, [1, 2, 3, 4], 3))!]).toEqual([1, 3, 4]);
    nav.plain = (a, b) => (b === 3 ? null : reply([a, b], 1));
    expect(await selectionNodes(nav, [1, 2, 3], 5)).toBeNull();
  });

  it("builds a path assignment", () => {
    const a = pathAssignment(Int32Array.of(1, 2), unitMap({ kind: "beat" }), 4);
    expect(a).toMatchObject({ kind: "path", startUnit: 4 });
    expect(() => pathAssignment(new Int32Array(0), unitMap({ kind: "beat" }), 0)).toThrow();
  });
});

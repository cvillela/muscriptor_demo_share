import { describe, expect, it } from "vitest";
import { maskOnly } from "../navigation/mask";
import {
  noteHash, pointAt, randomNoteAssignment, randomPool, WalkBuffer, type PathAssignment, type WalkAssignment,
} from "./assignments";
import { NO_POINT, RevoicingResolver } from "./resolver";
import { unitMap } from "./units";

const seconds = unitMap({ kind: "seconds", seconds: 1 });

describe("pointAt", () => {
  it("static plays one point everywhere", () => {
    expect(pointAt({ kind: "static", point: 7 }, -3, 0, 0)).toBe(7);
    expect(pointAt({ kind: "static", point: 7 }, 999, 2, 5)).toBe(7);
  });

  it("path plays one node per unit from startUnit, holding both ends", () => {
    const a: PathAssignment = { kind: "path", nodes: Int32Array.of(4, 5, 6), units: seconds, startUnit: 10 };
    expect([8, 10, 11, 12, 13, 50].map((u) => pointAt(a, u, 0, 0))).toEqual([4, 4, 5, 6, 6, 6]);
  });

  it("walk plays its start node until nodes arrive, then holds the last when dry", () => {
    const a: WalkAssignment = {
      kind: "walk", sessionId: 1, units: seconds, startUnit: 2, startNode: 9, buffer: new WalkBuffer(2),
    };
    expect(pointAt(a, 5, 0, 0)).toBe(9);
    a.buffer.append([9, 3, 8]);
    expect([0, 2, 3, 4, 7].map((u) => pointAt(a, u, 0, 0))).toEqual([9, 9, 3, 8, 8]);
  });

  it("randomNote picks a pool member by hash of (seed, channel, note)", () => {
    const a = randomNoteAssignment(maskOnly(50, [3, 10, 20, 30, 40]), 42, 4);
    expect(a.pool.length).toBe(4);
    for (let note = 0; note < 40; note++) {
      const p = pointAt(a, 0, 1, note);
      expect(a.pool).toContain(p);
      expect(pointAt(a, 123, 1, note)).toBe(p); // the unit does not matter
    }
  });
});

describe("random-note pool", () => {
  it("draws distinct mask members, the same for the same seed", () => {
    const mask = maskOnly(1000, Array.from({ length: 200 }, (_, i) => i * 5));
    const a = randomPool(mask, 7, 16);
    expect(new Set(a).size).toBe(16);
    for (const p of a) expect(mask[p]).toBe(1);
    expect(randomPool(mask, 7, 16)).toEqual(a);
    expect(randomPool(mask, 8, 16)).not.toEqual(a);
  });

  it("takes the whole mask when it is smaller than the pool", () => {
    expect([...randomPool(maskOnly(10, [2, 5]), 1, 16)].sort()).toEqual([2, 5]);
    expect(randomPool(new Uint8Array(10), 1, 16).length).toBe(0);
  });

  it("hashes spread notes over the pool", () => {
    const counts = new Array<number>(8).fill(0);
    for (let note = 0; note < 8000; note++) counts[noteHash(3, 0, note) % 8]!++;
    for (const c of counts) expect(c).toBeGreaterThan(800);
  });
});

describe("random-note determinism across seeks", () => {
  it("gives every note the same point however the song is visited", () => {
    const resolver = new RevoicingResolver();
    const assignment = randomNoteAssignment(maskOnly(100, Array.from({ length: 40 }, (_, i) => i * 2)), 99, 16);
    resolver.set(0, assignment);
    resolver.set(5, assignment); // a duplicate with the same assignment still picks its own timbres
    const forward = Array.from({ length: 64 }, (_, i) => resolver.pointFor(0, i, i * 0.25));
    const order = [40, 41, 42, 3, 4, 5, 60, 0, 1, 2];
    for (const i of order) expect(resolver.pointFor(0, i, i * 0.25)).toBe(forward[i]);
    const dup = Array.from({ length: 64 }, (_, i) => resolver.pointFor(5, i, i * 0.25));
    expect(dup).not.toEqual(forward);
    expect(new Set(forward).size).toBeGreaterThan(8);
  });

  it("returns NO_POINT for a channel without an assignment", () => {
    expect(new RevoicingResolver().pointFor(3, 0, 0)).toBe(NO_POINT);
  });
});

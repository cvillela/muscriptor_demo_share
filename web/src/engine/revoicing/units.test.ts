import { describe, expect, it } from "vitest";
import { FALLBACK_SECONDS, unitMap, type BeatGrid } from "./units";

const grid: BeatGrid = { beats: [0.5, 1.0, 1.5, 2.25, 3.0], downbeats: [0.5, 2.25] };

describe("units without a beat grid", () => {
  it("maps seconds(n) units by plain division", () => {
    const m = unitMap({ kind: "seconds", seconds: 0.5 });
    expect([m.indexAt(0), m.indexAt(0.49), m.indexAt(0.5), m.indexAt(3.2)]).toEqual([0, 0, 1, 6]);
    expect(m.timeOf(6)).toBe(3);
    expect(m.positionAt(0.75)).toBeCloseTo(1.5, 12);
  });

  it("falls back to fixed-length units for beats and bars", () => {
    for (const kind of ["beat", "bar"] as const) {
      const m = unitMap({ kind }, null);
      expect(m.indexAt(2.5)).toBe(Math.floor(2.5 / FALLBACK_SECONDS));
      expect(m.timeOf(3)).toBe(3 * FALLBACK_SECONDS);
    }
    expect(unitMap({ kind: "beat" }, { beats: [1], downbeats: [] }, 0.25).indexAt(1)).toBe(4);
  });

  it("rejects a non-positive unit length", () => {
    expect(() => unitMap({ kind: "seconds", seconds: 0 })).toThrow(RangeError);
  });
});

describe("units on a beat grid", () => {
  const beats = unitMap({ kind: "beat" }, grid);

  it("finds the beat containing a time (binary search)", () => {
    expect(beats.indexAt(0.5)).toBe(0);
    expect(beats.indexAt(0.99)).toBe(0);
    expect(beats.indexAt(1.0)).toBe(1);
    expect(beats.indexAt(2.0)).toBe(2);
    expect(beats.indexAt(2.25)).toBe(3);
    expect(beats.positionAt(1.875)).toBeCloseTo(2.5, 12);
  });

  it("extrapolates the last interval past the last beat and the first before the first", () => {
    expect(beats.indexAt(3.0)).toBe(4);
    expect(beats.indexAt(3.74)).toBe(4);
    expect(beats.indexAt(3.75)).toBe(5);
    expect(beats.timeOf(6)).toBeCloseTo(4.5, 12);
    expect(beats.indexAt(0.25)).toBe(-1);
    expect(beats.timeOf(-1)).toBeCloseTo(0, 12);
  });

  it("round-trips unit starts", () => {
    for (let i = -2; i < 10; i++) expect(beats.indexAt(beats.timeOf(i) + 1e-9)).toBe(i);
  });

  it("counts bars on the downbeats", () => {
    const bars = unitMap({ kind: "bar" }, grid);
    expect([bars.indexAt(0.5), bars.indexAt(2.2), bars.indexAt(2.25), bars.indexAt(3.99)]).toEqual([0, 0, 1, 1]);
    expect(bars.indexAt(4.0)).toBe(2); // 2.25 + the last bar's 1.75 s
  });

  it("rejects a grid that does not ascend", () => {
    expect(() => unitMap({ kind: "beat" }, { beats: [0, 1, 1], downbeats: [] })).toThrow(RangeError);
  });
});

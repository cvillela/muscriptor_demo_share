import { describe, expect, it } from "vitest";
import { applyFloor, categoryColours, familyGroupPalettes, umapColours } from "./colours";
import { delays, morphPos, morphT, phases } from "./morph";
import { Quality } from "./quality";

describe("morph (CPU mirror of the shader)", () => {
  it("starts at 0 and ends at 1 whatever the delay", () => {
    expect(morphT(0, .5, .2)).toBe(0);
    expect(morphT(1, .9, .2)).toBe(1);
  });
  it("waits for its delay", () => { expect(morphT(.1, 1, .5)).toBe(0); });
  it("moves on a straight line without an arc", () => {
    const out: [number, number, number] = [0, 0, 0];
    morphPos(new Float32Array([0, 0, 0]), new Float32Array([2, 0, 0]), 0, .5, 0, .3, out);
    expect(out).toEqual([1, 0, 0]);
  });
  it("bends off the line with an arc and lands on the target", () => {
    const a = new Float32Array([0, 0, 0]), b = new Float32Array([2, 0, 0]), out: [number, number, number] = [0, 0, 0];
    morphPos(a, b, 0, .5, .2, .3, out);
    expect(Math.hypot(out[1], out[2])).toBeGreaterThan(.1);
    morphPos(a, b, 0, 1, .2, .3, out);
    expect(out[0]).toBeCloseTo(2); expect(out[1]).toBeCloseTo(0);
  });
  it("centre delays span 0..1, inside out", () => {
    const d = delays("centre", new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]), [0, 0, 0], phases(3));
    expect(Array.from(d)).toEqual([0, .5, 1]);
  });
});

describe("colours (as the lab)", () => {
  it("applies contrast around 0.5 and clips", () => {
    expect(Array.from(umapColours(new Float32Array([.5, .9, .1]), 2))).toEqual([.5, 1, 0].map((x) => expect.closeTo(x, 5)));
  });
  it("lifts dark points to the floor on all channels alike", () => {
    const c = applyFloor(new Float32Array([0, 0, 0, 1, 1, 1]), .2);
    expect(c[0]).toBeCloseTo(.2); expect(c[2]).toBeCloseTo(.2); expect(c[3]).toBe(1);
  });
  it("gives every group a colour in its family's hue", () => {
    const p = familyGroupPalettes(2, [0, 0, 1]);
    expect(p.family).toHaveLength(2); expect(p.group).toHaveLength(3);
    expect(Array.from(categoryColours([2], p.group))).toEqual(p.group[2]!.map((x) => expect.closeTo(x, 5)));
  });
});

describe("adaptive quality", () => {
  it("drops one level after sustained slow frames and starts lower on touch", () => {
    (globalThis as { devicePixelRatio?: number }).devicePixelRatio = 2;
    let px = 2;
    const q = new Quality({ getPixelRatio: () => px, setPixelRatio: (v) => { px = v; } }, false);
    for (let i = 0; i < 400; i++) q.frame(40);
    expect(q.level).toBeGreaterThan(0);
    expect(new Quality({ getPixelRatio: () => 2, setPixelRatio: () => {} }, true).level).toBe(1);
  });
});

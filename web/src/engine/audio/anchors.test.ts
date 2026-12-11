import { describe, expect, it } from "vitest";
import { AnchorRing } from "./anchors";

describe("AnchorRing capacity", () => {
  it("is ceil(1.15 s / tick) + 16", () => {
    expect(AnchorRing.capacityFor(25)).toBe(62);
    expect(AnchorRing.capacityFor(10)).toBe(131);
    expect(AnchorRing.capacityFor(100)).toBe(28);
    expect(new AnchorRing().capacity).toBe(62);
    expect(() => AnchorRing.capacityFor(0)).toThrow(RangeError);
  });

  it("holds every anchor a 5 ms tick can create within 1.15 s", () => {
    const ring = new AnchorRing(5);
    for (let i = 1; i <= 230; i++) ring.push(i * 0.005);
    expect(ring.size).toBe(231);
    expect(ring.at(0.5).ctx).toBeCloseTo(0.5, 9);
  });

  it("rewrites the newest anchor when full instead of growing", () => {
    const ring = new AnchorRing(100);
    for (let i = 1; i <= 100; i++) ring.push(i);
    expect(ring.size).toBe(ring.capacity);
  });
});

import { describe, expect, it } from "vitest";
import { maskAll, maskAnd, maskCount, maskExcept, maskNot, maskOnly, maskOr } from "./mask";

describe("masks", () => {
  it("builds only/except/all masks", () => {
    expect(Array.from(maskOnly(5, [1, 3]))).toEqual([0, 1, 0, 1, 0]);
    expect(Array.from(maskExcept(5, [1, 3]))).toEqual([1, 0, 1, 0, 1]);
    expect(maskCount(maskAll(7))).toBe(7);
  });

  it("combines masks, writing into out when given", () => {
    const a = maskOnly(4, [0, 1]);
    const b = maskOnly(4, [1, 2]);
    expect(Array.from(maskAnd(a, b))).toEqual([0, 1, 0, 0]);
    expect(Array.from(maskOr(a, b))).toEqual([1, 1, 1, 0]);
    expect(Array.from(maskNot(a))).toEqual([0, 0, 1, 1]);
    const out = new Uint8Array(4);
    expect(maskAnd(a, b, out)).toBe(out);
    expect(maskCount(maskOr(a, b, out))).toBe(3);
  });
});

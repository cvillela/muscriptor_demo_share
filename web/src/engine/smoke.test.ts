import { describe, expect, it } from "vitest";

describe("toolchain", () => {
  it("runs a test under strict TypeScript", () => {
    const values: readonly number[] = [1, 2, 3];
    const first = values[0] ?? 0;
    expect(first + values.length).toBe(4);
  });
});

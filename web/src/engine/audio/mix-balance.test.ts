import { describe, expect, it } from "vitest";
import { balanceGains, unionLength } from "./mix-balance";
import type { EngineNote } from "./types";

const n = (start: number, end: number, track: number, pitch = 60): EngineNote => ({ start, end, track, pitch });

describe("mix balance", () => {
  it("measures the union of overlapping notes", () => {
    expect(unionLength([[0, 2], [1, 3], [5, 6]])).toBe(4);
  });
  it("turns a 4-note chord track down by half against a single-note track", () => {
    const chord = [0, 1, 2, 3].map((k) => n(0, 2, 0, 60 + k)), line = [n(0, 2, 1)];
    const g = balanceGains([...chord, ...line], () => false, 2, null);
    expect(g.get(0)! / g.get(1)!).toBeCloseTo(.5, 5);
  });
  it("matches a louder original with a louder mix", () => {
    const notes = [n(0, 2, 0)];
    const quiet = balanceGains(notes, () => false, 2, .05).get(0)!, loud = balanceGains(notes, () => false, 2, .2).get(0)!;
    expect(loud / quiet).toBeCloseTo(4, 5);
  });
});

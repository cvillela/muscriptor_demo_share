import { describe, expect, it } from "vitest";
import { foldIntoRange, samplePitch, type PitchPolicy } from "./pitch-map";
import type { PointInfo } from "./types";

const FOLD: PitchPolicy = { outOfRange: "octave-fold", unknownRange: "assume-full" };
const SKIP: PitchPolicy = { outOfRange: "skip", unknownRange: "assume-full" };
const piano: PointInfo = { isDrum: false, rangeLow: 48, rangeHigh: 72, homePitch: 60 };
const kick: PointInfo = { isDrum: true, rangeLow: 36, rangeHigh: 36, homePitch: 36 };
const unknown: PointInfo = { isDrum: false, rangeLow: 255, rangeHigh: 255, homePitch: 62 };

describe("pitch map", () => {
  it("plays in-range pitches as themselves under both policies", () => {
    for (const p of [48, 60, 72]) {
      expect(samplePitch(piano, p, FOLD)).toBe(p);
      expect(samplePitch(piano, p, SKIP)).toBe(p);
    }
  });

  it("folds out-of-range pitches by octaves into the range", () => {
    expect(samplePitch(piano, 36, FOLD)).toBe(48);
    expect(samplePitch(piano, 25, FOLD)).toBe(49);
    expect(samplePitch(piano, 84, FOLD)).toBe(72);
    expect(samplePitch(piano, 97, FOLD)).toBe(61);
    expect(samplePitch(piano, 0, FOLD)).toBe(48);
    expect(samplePitch(piano, 127, FOLD)).toBe(67);
  });

  it("skips out-of-range pitches under skip", () => {
    expect(samplePitch(piano, 47, SKIP)).toBeNull();
    expect(samplePitch(piano, 73, SKIP)).toBeNull();
  });

  it("returns null when no octave of the pitch class is in a narrow range", () => {
    expect(foldIntoRange(61, 64, 67)).toBeNull();
    expect(foldIntoRange(52, 64, 67)).toBe(64);
    expect(foldIntoRange(60, 70, 69)).toBeNull();
  });

  it("maps every note of a drum point to its single sample", () => {
    for (const p of [0, 36, 38, 127]) {
      expect(samplePitch(kick, p, FOLD)).toBe(36);
      expect(samplePitch(kick, p, SKIP)).toBe(36);
    }
  });

  it("assume-full plays any pitch of an unknown-range point", () => {
    expect(samplePitch(unknown, 30, FOLD)).toBe(30);
    expect(samplePitch(unknown, 100, SKIP)).toBe(100);
  });

  it("home-only treats an unknown range as the home pitch alone", () => {
    const fold: PitchPolicy = { outOfRange: "octave-fold", unknownRange: "home-only" };
    const skip: PitchPolicy = { outOfRange: "skip", unknownRange: "home-only" };
    expect(samplePitch(unknown, 62, skip)).toBe(62);
    expect(samplePitch(unknown, 74, fold)).toBe(62);
    expect(samplePitch(unknown, 63, fold)).toBeNull();
    expect(samplePitch(unknown, 74, skip)).toBeNull();
  });

  it("falls back to the note's own pitch when even the home pitch is unknown", () => {
    const blank: PointInfo = { isDrum: false, rangeLow: 255, rangeHigh: 255, homePitch: 255 };
    const drum: PointInfo = { isDrum: true, rangeLow: 255, rangeHigh: 255, homePitch: 255 };
    expect(samplePitch(blank, 50, { outOfRange: "skip", unknownRange: "home-only" })).toBe(50);
    expect(samplePitch(drum, 38, FOLD)).toBe(38);
  });
});

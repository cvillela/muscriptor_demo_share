import { describe, expect, it } from "vitest";
import { loudnessGain, normalizeLoudness } from "./loudness";

const buf = (data: number[], sampleRate = 10) => ({ numberOfChannels: 1, sampleRate, length: data.length,
  getChannelData: () => Float32Array.from(data) });
const F = Math.fround;
const mutable = (data: number[]) => { const d = Float32Array.from(data); return { numberOfChannels: 1, sampleRate: 10, length: d.length, getChannelData: () => d }; };

describe("loudness", () => {
  it("brings quiet and loud notes to the same RMS", () => {
    const quiet = mutable(Array(10).fill(.01)), loud = mutable(Array(10).fill(.05));
    const o = { targetDb: -40, windowS: 1, peakMax: 1 };
    normalizeLoudness(quiet, o); normalizeLoudness(loud, o);
    expect(quiet.getChannelData()[0]).toBeCloseTo(loud.getChannelData()[0]!, 5);
  });
  it("never pushes the peak above peakMax", () => {
    const g = loudnessGain(buf([.9, 0, 0, 0, 0, 0, 0, 0, 0, 0]), { targetDb: 0, windowS: 1, peakMax: .89, maxGain: 100 });
    expect(F(.9) * g).toBeLessThanOrEqual(.89 + 1e-6);
  });
  it("leaves silence alone", () => { expect(loudnessGain(buf(Array(10).fill(0)))).toBe(1); });
});

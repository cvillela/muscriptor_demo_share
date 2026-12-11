import { describe, expect, it } from "vitest";
import { FakePort, type FakeGain } from "./fake-port";
import { Mixer, effectiveGain, originalGain, revoicedGain, type ChannelState } from "./mixer";

const ch = (muted: boolean, soloed: boolean, gain = 0.8): ChannelState =>
  ({ id: 0, track: 0, gain, muted, soloed });

describe("mute and solo truth table", () => {
  it.each([
    // muted, soloed, anySolo -> sounds
    [false, false, false, true],
    [true, false, false, false],
    [false, true, true, true],
    [true, true, true, false], // mute always wins
    [false, false, true, false], // someone else is soloed
    [true, false, true, false],
  ])("muted=%s soloed=%s anySolo=%s -> %s", (muted, soloed, anySolo, sounds) => {
    expect(effectiveGain(ch(muted, soloed), anySolo)).toBe(sounds ? 0.8 : 0);
  });
});

describe("equal-power blend", () => {
  it("keeps total power at 1 across the slider", () => {
    for (let b = 0; b <= 1.0001; b += 0.05) {
      expect(originalGain(b) ** 2 + revoicedGain(b) ** 2).toBeCloseTo(1, 12);
    }
  });

  it("has the expected end and middle values, clamped outside [0, 1]", () => {
    expect([originalGain(0), revoicedGain(0)]).toEqual([1, 0]);
    expect(originalGain(1)).toBeCloseTo(0, 12);
    expect(revoicedGain(1)).toBe(1);
    expect(originalGain(0.5)).toBeCloseTo(Math.SQRT1_2, 12);
    expect(revoicedGain(0.5)).toBeCloseTo(Math.SQRT1_2, 12);
    expect(revoicedGain(-1)).toBe(0);
    expect(originalGain(2)).toBeCloseTo(0, 12);
  });
});

function setup() {
  const port = new FakePort();
  const mixer = new Mixer(port);
  for (const t of [0, 1, 2]) mixer.addChannel(t, t);
  const node = (id: number) => mixer.input(id) as FakeGain;
  return { port, mixer, node };
}

describe("mixer channels", () => {
  it("applies DAW solo across channels, with ramps", () => {
    const { port, mixer, node } = setup();
    port.currentTime = 2;
    mixer.setSolo(1, true);
    expect([0, 1, 2].map((id) => mixer.isAudible(id))).toEqual([false, true, false]);
    expect(node(0).gain.last()).toEqual({ kind: "target", value: 0, time: 2, tau: 0.01 / 3 });
    expect(node(1).gain.last()).toMatchObject({ kind: "target", value: 1 });
    mixer.setMute(1, true);
    expect([0, 1, 2].map((id) => mixer.isAudible(id))).toEqual([false, false, false]);
    mixer.setSolo(1, false);
    expect([0, 1, 2].map((id) => mixer.isAudible(id))).toEqual([true, false, true]);
    mixer.setGain(2, 0.25);
    expect(node(2).gain.last()).toMatchObject({ kind: "target", value: 0.25 });
  });

  it("ramps the buses on blend changes", () => {
    const { mixer } = setup();
    expect(mixer.getBlend()).toBe(0.5);
    mixer.setBlend(1);
    expect((mixer.revoicedBus as FakeGain).gain.last()).toMatchObject({ kind: "target", value: 1 });
    expect((mixer.originalBus as FakeGain).gain.last()!.value).toBeCloseTo(0, 12);
  });

  it("adds a duplicate channel over the same track and removes it with a fade", () => {
    const { port, mixer, node } = setup();
    mixer.addChannel(7, 0);
    expect(mixer.channelsFor(0).map((c) => c.id)).toEqual([0, 7]);
    expect(() => mixer.addChannel(7, 1)).toThrow();
    mixer.setSolo(7, true);
    expect(mixer.isAudible(0)).toBe(false);
    const dup = node(7);
    mixer.removeChannel(7);
    expect(mixer.isAudible(0)).toBe(true); // the solo went with it
    expect(mixer.channelsFor(0).map((c) => c.id)).toEqual([0]);
    expect(dup.gain.last()).toMatchObject({ kind: "target", value: 0 });
    mixer.sweep(port.currentTime + 0.001);
    expect(dup.disconnected).toBe(false);
    mixer.sweep(port.currentTime + 1);
    expect(dup.disconnected).toBe(true);
    expect(mixer.channelsFor(9)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { FakeNode, FakePort, fakeBuffer, type FakeGain, type FakeSource } from "./fake-port";
import { VoicePool, type VoiceOptions } from "./voice";

function setup(options: VoiceOptions = {}) {
  const port = new FakePort();
  const pool = new VoicePool(port, options);
  const dest = new FakeNode();
  const voice = (i: number) => ({ source: port.sources[i] as FakeSource, gain: port.gains[i] as FakeGain });
  return { port, pool, dest, voice };
}

describe("voice envelopes", () => {
  it("de-clicks the attack and fades out after a melodic note's end", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(2), 1, 1.5);
    const { source, gain } = voice(0);
    expect(gain.gain.events).toEqual([
      { kind: "set", value: 0, time: 1 },
      { kind: "ramp", value: 1, time: expect.closeTo(1.002, 12) },
      { kind: "set", value: 1, time: 1.5 },
      { kind: "ramp", value: 0, time: expect.closeTo(1.53, 12) },
    ]);
    expect(source.startArgs).toEqual({ when: 1, offset: 0 });
    expect(source.stopTime).toBeCloseTo(1.53, 12);
    expect(source.outputs).toContain(gain);
    expect(gain.outputs).toContain(dest);
  });

  it("fades out before the buffer runs out on long notes", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(0.5), 1, 3);
    const ev = voice(0).gain.gain.events;
    expect(ev[2]!.time).toBeCloseTo(1.47, 12);
    expect(voice(0).source.stopTime).toBeCloseTo(1.5, 12);
  });

  it("keeps the attack whole on very short notes", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(1), 1, 1.0005);
    expect(voice(0).gain.gain.events[2]!.time).toBeCloseTo(1.002, 12);
    expect(voice(0).source.stopTime).toBeCloseTo(1.032, 12);
  });

  it("plays a drum hit's sample out", () => {
    const { pool, dest, voice } = setup();
    pool.start(9, dest, fakeBuffer(0.4), 2, null);
    expect(voice(0).source.stopTime).toBeCloseTo(2.4, 12);
    expect(voice(0).gain.gain.events[3]).toMatchObject({ kind: "ramp", value: 0 });
  });

  it("applies the priming offset by skipping into, or delaying, the sample", () => {
    const skip = setup({ primingOffset: 0.01 });
    skip.pool.start(0, skip.dest, fakeBuffer(1), 1, null);
    expect(skip.voice(0).source.startArgs).toEqual({ when: 1, offset: 0.01 });
    expect(skip.voice(0).source.stopTime).toBeCloseTo(1.99, 12);
    const late = setup({ primingOffset: -0.01 });
    late.pool.start(0, late.dest, fakeBuffer(1), 1, 1.5);
    expect(late.voice(0).source.startArgs).toEqual({ when: 1.01, offset: 0 });
    expect(late.voice(0).gain.gain.events[2]!.time).toBeCloseTo(1.51, 12);
  });
});

describe("voice polyphony and stopping", () => {
  it("steals the oldest voice of a channel beyond the cap, with a fade", () => {
    const { pool, dest, voice } = setup({ maxPerChannel: 2 });
    pool.start(0, dest, fakeBuffer(5), 0, 4);
    pool.start(0, dest, fakeBuffer(5), 0.1, 4);
    pool.start(1, dest, fakeBuffer(5), 0.15, 4); // other channel: not counted
    pool.start(0, dest, fakeBuffer(5), 0.2, 4);
    const stolen = voice(0);
    expect(stolen.gain.gain.events.slice(4)).toEqual([
      { kind: "cancel", value: 0, time: 0.2 },
      { kind: "set", value: 1, time: 0.2 },
      { kind: "ramp", value: 0, time: expect.closeTo(0.21, 12) },
    ]);
    expect(stolen.source.stopTime).toBeCloseTo(0.21, 12);
    expect(voice(1).source.stopTime).toBeCloseTo(4.03, 12);
    expect(voice(2).source.stopTime).toBeCloseTo(4.03, 12);
  });

  it("stops voices from now: fades playing ones, cancels future ones, leaves releasing ones", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(5), 0, 4); // playing at 1
    pool.start(0, dest, fakeBuffer(5), 2, 3); // not started yet
    pool.start(1, dest, fakeBuffer(5), 0, 0.99); // releasing at 1
    pool.stopAll(1);
    expect(voice(0).source.stopTime).toBeCloseTo(1.01, 12);
    expect(voice(1).source.stopTime).toBe(1);
    expect(voice(2).source.stopTime).toBeCloseTo(1.02, 12);
  });

  it("stops one channel only when asked", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(5), 0, 4);
    pool.start(1, dest, fakeBuffer(5), 0, 4);
    pool.stopAll(1, 1);
    expect(voice(0).source.stopTime).toBeCloseTo(4.03, 12);
    expect(voice(1).source.stopTime).toBeCloseTo(1.01, 12);
  });

  it("disconnects and recycles finished voices", () => {
    const { pool, dest, voice } = setup();
    pool.start(0, dest, fakeBuffer(5), 0, 1);
    pool.start(0, dest, fakeBuffer(5), 0, 2);
    pool.sweep(1.5);
    expect(pool.count).toBe(1);
    expect(voice(0).source.disconnected && voice(0).gain.disconnected).toBe(true);
    expect(voice(1).gain.disconnected).toBe(false);
    pool.sweep(3);
    expect(pool.count).toBe(0);
  });
});

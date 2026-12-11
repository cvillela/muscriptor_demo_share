import { describe, expect, it } from "vitest";
import { FakeNode, FakePort, fakeBuffer } from "./fake-port";
import { OriginalPlayer } from "./original";

function setup() {
  const port = new FakePort();
  const bus = new FakeNode();
  const player = new OriginalPlayer(port, bus);
  player.buffer = fakeBuffer(60, 2);
  return { port, bus, player };
}

describe("original recording", () => {
  it("starts on the anchor at the song offset, with a fade-in", () => {
    const { port, bus, player } = setup();
    player.start(1.05, 12.5, null);
    const src = port.sources[0]!;
    expect(src.startArgs).toEqual({ when: 1.05, offset: 12.5 });
    expect(src.loop).toBe(false);
    expect(port.gains[0]!.gain.events.slice(0, 2)).toEqual([
      { kind: "set", value: 0, time: 1.05 },
      { kind: "ramp", value: 1, time: expect.closeTo(1.06, 12) },
    ]);
    expect(port.gains[0]!.outputs).toContain(bus);
  });

  it("loops with the buffer's own loop points, unless already past the loop", () => {
    const { port, player } = setup();
    player.start(0, 5, { start: 10, end: 20 });
    expect(port.sources[0]).toMatchObject({ loop: true, loopStart: 10, loopEnd: 20 });
    player.start(1, 25, { start: 10, end: 20 });
    expect(port.sources[1]!.loop).toBe(false);
  });

});

describe("original recording: restarts and stops", () => {
  it("crossfades a restart at the same instant", () => {
    const { port, player } = setup();
    player.start(0, 0, null);
    player.start(3, 3, { start: 0, end: 4 });
    const old = port.gains[0]!.gain.events;
    expect(old.slice(-3)).toEqual([
      { kind: "cancel", value: 0, time: 3 },
      { kind: "set", value: 1, time: 3 },
      { kind: "ramp", value: 0, time: expect.closeTo(3.01, 12) },
    ]);
    expect(port.sources[0]!.stopTime).toBeCloseTo(3.01, 12);
    expect(port.sources[1]!.startArgs).toEqual({ when: 3, offset: 3 });
  });

  it("fades out on stop and disconnects after the fade", () => {
    const { port, player } = setup();
    player.start(0, 0, null);
    player.stop(2);
    expect(port.gains[0]!.gain.last()).toEqual({ kind: "target", value: 0, time: 2, tau: 0.01 / 3 });
    expect(port.sources[0]!.stopTime).toBeCloseTo(2.03, 12);
    expect(player.isPlaying).toBe(false);
    player.sweep(2.01);
    expect(port.sources[0]!.disconnected).toBe(false);
    player.sweep(2.1);
    expect(port.sources[0]!.disconnected).toBe(true);
  });

  it("does nothing without a buffer or past its end", () => {
    const { port, player } = setup();
    player.start(0, 61, null);
    player.buffer = null;
    player.start(0, 0, null);
    expect(port.sources).toHaveLength(0);
  });
});

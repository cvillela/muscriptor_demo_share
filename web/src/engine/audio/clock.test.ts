import { describe, expect, it } from "vitest";
import { Transport } from "./clock";
import { FakePort } from "./fake-port";

function setup() {
  const port = new FakePort();
  return { port, t: new Transport(port) };
}

describe("transport anchoring", () => {
  it("derives song time from the context clock through one anchor", () => {
    const { port, t } = setup();
    expect(t.songTime()).toBe(0);
    port.currentTime = 0.5;
    t.play(1);
    expect(t.songTime()).toBe(0); // before the anchor: clamped to its song time
    port.currentTime = 3.25;
    expect(t.songTime()).toBeCloseTo(2.25, 12);
    port.currentTime = 1000.125;
    expect(t.songTime()).toBeCloseTo(999.125, 9); // no drift: pure arithmetic
  });

  it("pauses, resumes and seeks", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 4;
    expect(t.pause()).toBe(4);
    port.currentTime = 10;
    expect(t.songTime()).toBe(4);
    t.play(10.05);
    port.currentTime = 11.05;
    expect(t.songTime()).toBeCloseTo(5, 12);
    t.seek(30, 11.1);
    port.currentTime = 12.1;
    expect(t.songTime()).toBeCloseTo(31, 12);
    t.pause();
    t.seek(7, 0);
    expect(t.songTime()).toBe(7);
  });

  it("bumps the epoch on every re-anchor", () => {
    const { t } = setup();
    const e0 = t.epoch;
    t.play(0);
    t.seek(3, 0.1);
    t.setLoop({ start: 1, end: 2 }, 0.2);
    expect(t.epoch).toBe(e0 + 3);
  });
});

describe("transport loops", () => {
  it("wraps song time inside the loop region", () => {
    const { t } = setup();
    t.setLoop({ start: 2, end: 6 }, 0);
    t.play(0);
    expect(t.songTimeAt(1)).toBeCloseTo(1, 12);
    expect(t.songTimeAt(5.5)).toBeCloseTo(5.5, 12);
    expect(t.songTimeAt(6)).toBeCloseTo(2, 12);
    expect(t.songTimeAt(9)).toBeCloseTo(5, 12);
    expect(t.songTimeAt(10.5)).toBeCloseTo(2.5, 12);
  });

  it("never wraps a playhead that starts past the loop end", () => {
    const { t } = setup();
    t.setLoop({ start: 2, end: 6 }, 0);
    t.seek(8, 0);
    t.play(0);
    expect(t.songTimeAt(5)).toBeCloseTo(13, 12);
  });

  it("splits a window into one segment per pass, covering it exactly", () => {
    const { t } = setup();
    t.setLoop({ start: 2, end: 6 }, 0);
    t.play(1);
    const segs: number[][] = [];
    t.forEachSegment(0, 14, (a, b, off, pass) => segs.push([a, b, off, pass]));
    expect(segs).toEqual([
      [0, 6, 1, 0],
      [2, 6, 5, 1],
      [2, 5, 9, 2],
    ]);
  });

  it("changes the loop while playing without moving the playhead", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 5;
    const before = t.songTimeAt(5.15);
    t.setLoop({ start: 0, end: 8 }, 5.15);
    expect(t.anchorTime).toBe(5.15);
    expect(t.songTimeAt(5.15)).toBeCloseTo(before, 12);
    expect(t.songTimeAt(5.15 + 3)).toBeCloseTo(0.15, 12);
    expect(() => t.setLoop({ start: 3, end: 3 }, 6)).toThrow(RangeError);
  });
});

describe("songTimeForDisplay", () => {
  it("subtracts the output latency", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 5;
    port.outputLatency = 0.12;
    expect(t.songTimeForDisplay()).toBeCloseTo(4.88, 12);
    expect(t.songTime()).toBe(5);
  });

  it("prefers getOutputTimestamp, extrapolated to now", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 5;
    port.outputLatency = 0.5; // ignored when a timestamp exists
    port.timestamp = { contextTime: 4.8, performanceTime: 1000 };
    port.perfMs = 1050;
    expect(t.songTimeForDisplay()).toBeCloseTo(4.85, 12);
  });

  it("never runs ahead of the context clock, nor before the anchor", () => {
    const { port, t } = setup();
    t.seek(10, 0);
    t.play(1);
    port.currentTime = 1.02;
    port.outputLatency = 0.1;
    expect(t.songTimeForDisplay()).toBe(10);
    port.timestamp = { contextTime: 9, performanceTime: 0 };
    port.perfMs = 0;
    expect(t.songTimeForDisplay()).toBeCloseTo(10.02, 12);
  });
});

/** Samples song time every millisecond: it must advance exactly with the context clock, or wrap. */
function expectContinuous(t: Transport, from: number, to: number, loopStart: number) {
  let last = t.songTimeAt(from);
  for (let c = from + 0.001; c <= to; c += 0.001) {
    const s = t.songTimeAt(c);
    const wrapped = s < last && Math.abs(s - loopStart) < 0.0015;
    if (!wrapped) expect(s - last).toBeCloseTo(0.001, 9);
    last = s;
  }
}

describe("transport: loop changes while playing", () => {
  it("keeps the playhead continuous before, on and after the new anchor", () => {
    const { port, t } = setup();
    t.play(0.05);
    port.currentTime = 2;
    t.setLoop({ start: 1, end: 2.5 }, 2.15); // takes effect after the look-ahead
    expect(t.songTimeAt(2)).toBeCloseTo(1.95, 12); // not 2.1: no jump forward
    expect(t.songTimeAt(2.1)).toBeCloseTo(2.05, 12); // and no freeze
    expectContinuous(t, 2, 6, 1);
    expect(t.songTimeAt(2.5)).toBeCloseTo(2.45, 12);
    expect(t.songTimeAt(2.6)).toBeCloseTo(1.05, 12); // wrapped from 2.5 to 1
  });

  it("stays continuous across two quick changes and a clear", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 3;
    t.setLoop({ start: 0, end: 10 }, 3.15);
    t.setLoop({ start: 2, end: 4 }, 3.15); // before the first change's anchor
    expectContinuous(t, 3, 5, 2);
    t.setLoop(null, 5.15);
    expectContinuous(t, 5, 9, 2);
    expect(t.wrapTime).toBe(Infinity);
  });

});

describe("transport: loop changes faster than the look-ahead", () => {
  it("keeps every pending anchor when a tick moves the horizon between two changes", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 3;
    t.setLoop({ start: 0, end: 10 }, 3.15);
    port.currentTime = 3.025; // a tick: the horizon is now 3.175
    t.setLoop({ start: 0, end: 10.05 }, 3.175);
    expect([3.025, 3.1, 3.15, 3.175, 3.2].map((c) => t.songTimeAt(c))).toEqual(
      [3.025, 3.1, 3.15, 3.175, 3.2].map((v) => expect.closeTo(v, 12)),
    );
    expect(t.anchorCount).toBe(3);
    expectContinuous(t, 2.9, 3.5, 0);
  });

  it("drops an anchor only a second after the clock passed the next one", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 3;
    t.setLoop({ start: 0, end: 10 }, 3.15);
    port.currentTime = 3.9; // the display time (3.9 - latency) may still be before 3.15
    t.setLoop({ start: 0, end: 11 }, 4.05);
    expect(t.anchorCount).toBe(3);
    port.outputLatency = 0.8;
    expect(t.songTimeForDisplay()).toBeCloseTo(3.1, 12);
    port.currentTime = 4.2; // 1 s past 3.15: the play anchor is no longer reachable
    t.setLoop({ start: 0, end: 12 }, 4.35);
    expect(t.anchorCount).toBe(3);
    expectContinuous(t, 3.2, 5, 0);
  });

});

describe("transport: loop handle drags", () => {
  it("stays continuous while a loop handle is dragged (40 changes, 16 ms apart, ticks between)", () => {
    const { port, t } = setup();
    t.play(0);
    port.currentTime = 2;
    let horizon = 2.15;
    let nextTick = 2.025;
    let maxAnchors = 0;
    for (let k = 0; k < 40; k++) {
      port.currentTime = 2 + k * 0.016;
      while (nextTick <= port.currentTime) {
        horizon = nextTick + 0.15; // what the scheduler's tick does
        nextTick += 0.025;
      }
      t.setLoop({ start: 1, end: 5 + k * 0.05 }, horizon);
      maxAnchors = Math.max(maxAnchors, t.anchorCount);
    }
    expectContinuous(t, 1.5, 3.5, 1); // every 1 ms step is 1 ms (to 1e-9): no jump, no freeze
    expect(maxAnchors).toBeLessThanOrEqual(30); // one per tick, well inside the ring
  });
});

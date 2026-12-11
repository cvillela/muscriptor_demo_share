import { describe, expect, it } from "vitest";
import { advance } from "./fake-port";
import { lowerBound } from "./scheduler";
import { consecutiveRuns, harness, randomNotes, type Played } from "./scheduler-harness";
import type { EngineNote } from "./types";

/**
 * Checks that consecutive voices are spaced exactly by the song time between their notes, wrapping
 * from `loopEnd` to `loopStart` when the index jumps back: no note twice, none skipped, no gap.
 */
function expectSeamless(played: Played[], notes: EngineNote[], loopStart: number, loopEnd: number) {
  for (let k = 1; k < played.length; k++) {
    const p = played[k - 1]!;
    const q = played[k]!;
    const a = notes[p.index]!.start;
    const b = notes[q.index]!.start;
    const gap = q.index === p.index + 1 ? b - a : loopEnd - a + (b - loopStart);
    expect(q.when - p.when).toBeCloseTo(gap, 9);
  }
}

describe("scheduler: loops", () => {
  it("schedules each note in a loop once per pass, offset by the loop length", async () => {
    const notes = randomNotes(400, 20);
    const h = harness(notes);
    await h.preload();
    h.transport.setLoop({ start: 5, end: 15 }, 0);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 95, 7);
    const i5 = lowerBound(notes, 5);
    const i15 = lowerBound(notes, 15);
    const expected: number[] = [];
    for (let i = 0; i < i15; i++) expected.push(i);
    while (expected.length < h.played.length) for (let i = i5; i < i15; i++) expected.push(i);
    expect(h.played.map((p) => p.index)).toEqual(expected.slice(0, h.played.length));
    expect(h.played.length).toBeGreaterThan(i15 + 8 * (i15 - i5));
    expect(h.played[0]!.when).toBeCloseTo(notes[0]!.start + 0.05, 9);
    expectSeamless(h.played, notes, 5, 15);
  });

  it("stays exactly-once and seamless when the loop is set and cleared while playing", async () => {
    const notes = randomNotes(400, 20);
    const h = harness(notes);
    await h.preload();
    h.transport.play(0.05);
    advance(h.port, h.ticker, 2, 5);
    h.transport.setLoop({ start: 1, end: 3 }, h.scheduler.scheduledUntil); // as engine.setLoop does
    advance(h.port, h.ticker, 5, 5);
    h.transport.setLoop(null, h.scheduler.scheduledUntil);
    advance(h.port, h.ticker, 3, 5);
    const runs = consecutiveRuns(h.played.map((p) => p.index));
    const i1 = lowerBound(notes, 1);
    const i3 = lowerBound(notes, 3);
    expect(runs[0]).toEqual([0, i3 - 1]);
    for (const r of runs.slice(1, -1)) expect(r).toEqual([i1, i3 - 1]);
    expect(runs.length).toBeGreaterThan(3);
    expect(runs[runs.length - 1]![0]).toBe(i1);
    expect(runs[runs.length - 1]![1]).toBeGreaterThan(i3); // the loop was cleared: it runs on
    expectSeamless(h.played, notes, 1, 3);
    for (const p of h.played) expect(p.when).toBeGreaterThanOrEqual(p.at);
  });
});

describe("scheduler: notes crossing the loop end", () => {
  const notes: EngineNote[] = [
    { start: 0.1, end: 0.3, pitch: 36, track: 0 },
    { start: 0.8, end: 1.5, pitch: 36, track: 0 },
  ];

  it("releases them at the wrap by default", async () => {
    const h = harness(notes);
    await h.preload();
    h.transport.setLoop({ start: 0, end: 1 }, 0);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 1.8);
    expect(h.played.map((p) => [p.index, p.end])).toEqual([
      [0, expect.closeTo(0.35, 9)],
      [1, expect.closeTo(1.05, 9)], // cut where pass 0 wraps
      [0, expect.closeTo(1.35, 9)],
      [1, expect.closeTo(2.05, 9)], // and where pass 1 wraps
    ]);
  });

  it("lets them ring with loopWrap ring", async () => {
    const h = harness(notes, { prefetchHorizon: 0, loopWrap: "ring" });
    await h.preload();
    h.transport.setLoop({ start: 0, end: 1 }, 0);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 0.8);
    expect(h.played.map((p) => p.end)).toEqual([expect.closeTo(0.35, 9), expect.closeTo(1.55, 9)]);
  });

  it("cuts a drum sample at the wrap only if it would ring past it", async () => {
    const h = harness(notes);
    h.target.point = 2; // a drum point; its 0.5 s sample plays out unless the loop wraps first
    await h.preload(2);
    h.transport.setLoop({ start: 0, end: 1 }, 0);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 0.8);
    expect(h.played.map((p) => p.end)).toEqual([null, expect.closeTo(1.05, 9)]);
  });
});

import { describe, expect, it, vi } from "vitest";
import { advance } from "./fake-port";
import { lowerBound } from "./scheduler";
import { consecutiveRuns, flush, harness, randomNotes } from "./scheduler-harness";
import type { EngineNote } from "./types";

describe("lowerBound", () => {
  it("finds the first note at or after a time", () => {
    const notes = [0, 1, 1, 2].map((start) => ({ start, end: start, pitch: 60, track: 0 }));
    expect([-1, 0, 0.5, 1, 1.5, 2, 3].map((t) => lowerBound(notes, t))).toEqual([0, 0, 1, 1, 3, 3, 4]);
  });
});

describe("scheduler: exactly once", () => {
  it("schedules every note once, at its exact time, over a long jittery run", async () => {
    const notes = randomNotes(3000, 120);
    const h = harness(notes);
    await h.preload();
    h.transport.play(0.05);
    advance(h.port, h.ticker, 125, 9);
    expect(h.played.map((p) => p.index)).toEqual(notes.map((_, i) => i));
    for (const p of h.played) expect(p.when).toBeCloseTo(notes[p.index]!.start + 0.05, 9);
  });

  it("schedules each note once per stretch across seeks", async () => {
    const notes = randomNotes(2000, 100);
    const h = harness(notes);
    await h.preload();
    h.transport.play(0.05);
    advance(h.port, h.ticker, 10);
    h.transport.seek(50, h.port.currentTime + 0.05);
    advance(h.port, h.ticker, 10);
    h.transport.seek(5, h.port.currentTime + 0.05); // back over notes already played
    advance(h.port, h.ticker, 3);
    const runs = consecutiveRuns(h.played.map((p) => p.index));
    expect(runs.map((r) => r[0])).toEqual([0, lowerBound(notes, 50), lowerBound(notes, 5)]);
    expect(notes[runs[0]![1]]!.start).toBeGreaterThan(10);
    expect(notes[runs[1]![1]]!.start).toBeGreaterThan(60);
    expect(notes[runs[2]![1]]!.start).toBeGreaterThan(8);
  });
});

describe("scheduler: missing buffers and late timers", () => {
  it("skips and counts notes whose buffer is missing, never playing them late", async () => {
    const notes = randomNotes(200, 10);
    const h = harness(notes);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 0.3);
    expect(h.scheduler.lateNotes).toBeGreaterThan(0);
    await flush(); // the late requests land
    advance(h.port, h.ticker, 10);
    // Exactly once: every note was either played or counted late, none both, none twice.
    expect(h.late).toHaveLength(h.scheduler.lateNotes);
    const seen = [...h.played.map((p) => p.index), ...h.late].sort((x, y) => x - y);
    expect(seen).toEqual(notes.map((_, i) => i));
    for (const p of h.played) expect(p.when).toBeGreaterThanOrEqual(p.at);
    expect(h.played.length).toBeGreaterThan(0);
  });

  it("plays a slightly late note at once and skips a very late one", async () => {
    const notes: EngineNote[] = [
      { start: 1, end: 1.5, pitch: 60, track: 0 },
      { start: 2, end: 2.5, pitch: 60, track: 0 },
    ];
    const h = harness(notes, { prefetchHorizon: 0, lateTolerance: 0.02 });
    await h.preload();
    h.transport.play(0);
    h.port.currentTime = 1.01; // the timer stalled past the first note
    h.scheduler.tick();
    expect(h.played).toEqual([{ channel: 0, index: 0, when: 1.01, end: 1.5, at: 1.01 }]);
    h.port.currentTime = 2.05;
    h.scheduler.tick();
    expect(h.played).toHaveLength(1);
    expect(h.scheduler.missedDeadline).toBe(1);
  });
});

describe("scheduler: channels, ranges, prefetch", () => {
  it("asks the resolver per channel id and voices muted channels too (gain does the muting)", async () => {
    const notes = randomNotes(50, 5);
    const h = harness(notes);
    await h.preload();
    h.mixer.addChannel(7, 0);
    h.mixer.setMute(0, true);
    h.transport.play(0.05);
    advance(h.port, h.ticker, 6);
    expect(h.played.filter((p) => p.channel === 7)).toHaveLength(50);
    expect(h.played.filter((p) => p.channel === 0)).toHaveLength(50); // muted, still voiced at gain 0
    const asked = new Set(h.resolver.pointFor.mock.calls.map((c) => c[0]));
    expect([...asked].sort()).toEqual([0, 7]);
  });

  it("counts out-of-range notes under skip", async () => {
    const notes = [50, 61, 70].map((pitch, i) => ({ start: i * 0.1, end: i * 0.1 + 0.05, pitch, track: 0 }));
    const h = harness(notes);
    h.target.point = 1; // range 60..64
    for (let p = 60; p <= 64; p++) h.cache.prefetch(1, p);
    await flush();
    h.transport.play(0.05);
    advance(h.port, h.ticker, 1);
    expect(h.played.map((p) => p.index)).toEqual([1]);
    expect(h.scheduler.outOfRange).toBe(2);
  });

  it("prefetches ahead of the play cursor, due when the note plays", () => {
    const notes = randomNotes(100, 20);
    const h = harness(notes, { prefetchHorizon: 3 });
    const spy = vi.spyOn(h.cache, "prefetch");
    h.transport.play(0.05);
    h.scheduler.tick();
    const n = lowerBound(notes, 3 - 0.05);
    expect(spy.mock.calls.slice(0, n).map((c) => c[2])).toEqual(notes.slice(0, n).map((x) => x.start + 0.05));
  });
});

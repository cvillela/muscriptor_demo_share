// Planner coverage over a scripted playback: a walk on track 0 (beats), a static point and a random-note
// duplicate on track 1, worker latency on every navigation call, preset changes (one replying later than
// the transition lead), a loop with a preset change inside it, and seeks forward and back. Every played
// note's (point, sample pitch) must have been planned at least 1 s of playback earlier.
import { describe, expect, it } from "vitest";
import { FakeTicker } from "../audio/fake-port";
import { samplePitch, type PitchPolicy } from "../audio/pitch-map";
import type { EngineNote, PointInfo } from "../audio/types";
import { maskOnly } from "../navigation/mask";
import { pointAt, randomNoteAssignment, type WalkAssignment } from "./assignments";
import { FakeNav, settle, TestClock } from "./fake-nav";
import { Planner } from "./planner";
import { RevoicingResolver } from "./resolver";
import { PlanRunner } from "./runner";
import { TrackModel } from "./tracks";
import { transitionWalk, type TransitionOutcome } from "./transition";
import { unitMap } from "./units";
import { WalkFeeder } from "./walk-feed";

const STEP = 0.25;
const POLICY: PitchPolicy = { outOfRange: "octave-fold", unknownRange: "assume-full" };
const POINTS: PointInfo[] = Array.from({ length: 100 }, (_, i) =>
  ({ isDrum: false, rangeLow: 36 + (i % 12), rangeHigh: 84, homePitch: 60 }));
const BEATS = unitMap({ kind: "beat" }, {
  beats: Array.from({ length: 141 }, (_, i) => i * 0.5), downbeats: Array.from({ length: 36 }, (_, i) => i * 2),
});
const NOTES: EngineNote[] = [];
for (let k = 0; k * 0.25 < 70; k++) {
  for (const track of [0, 1]) NOTES.push({ start: k * 0.25, end: k * 0.25 + 0.2, pitch: 30 + ((k * 7 + track) % 60), track });
}

class Playback extends TestClock {
  isPlaying = false;
  elapsed = 0;
  checked = 0;
  readonly failures: string[] = [];
  readonly planned = new Map<string, number>();
  readonly nav = new FakeNav(100);
  readonly ticker = new FakeTicker();
  readonly resolver = new RevoicingResolver();
  readonly feeder = new WalkFeeder(this.nav, { batch: 8, clock: this, lead: 2 });
  readonly tracks = new TrackModel({
    sink: { addChannel: () => {}, removeChannel: () => {} }, resolver: this.resolver, points: POINTS,
    compatibility: "any", tracks: [{ track: 0, isDrum: false }, { track: 1, isDrum: false }],
    initial: (t) => ({ kind: "static", point: t.track }), onRelease: (a) => a.kind === "walk" && this.feeder.close(a),
  });
  readonly planner = new Planner({ notes: NOTES, channels: this.tracks, resolver: this.resolver, points: POINTS,
    policy: POLICY, feeder: this.feeder });
  readonly runner = new PlanRunner({ planner: this.planner, clock: this, contextTime: () => this.elapsed,
    ticker: this.ticker, sink: { prefetch: (p, pitch) => this.plan(p, pitch) } });

  private key(i: number, ch: number): string {
    const p = this.resolver.pointFor(ch, i, NOTES[i]!.start);
    return `${p}:${samplePitch(POINTS[p]!, NOTES[i]!.pitch, POLICY)}`;
  }

  private plan(point: number, pitch: number): void {
    const key = `${point}:${pitch}`;
    if (!this.planned.has(key)) this.planned.set(key, this.elapsed);
  }

  /** Plays the notes of [from, to) (song time) heard `offset` s of playback after now. */
  private hear(from: number, to: number, offset: number): void {
    for (let i = 0; i < NOTES.length; i++) {
      const n = NOTES[i]!;
      if (n.start < from || n.start >= to) continue;
      for (const ch of this.tracks.channelsFor(n.track)) {
        const at = this.elapsed + offset + (n.start - from);
        const when = this.planned.get(this.key(i, ch));
        if (when === undefined || when > at - 1) this.failures.push(`note ${i} ch ${ch} at ${n.start}: planned ${when}, heard ${at}`);
        this.checked++;
      }
    }
  }

  /** One step of playback: hear its notes (wrapping at the loop end), then advance time and tick. */
  async step(): Promise<void> {
    const from = this.t;
    const to = from + STEP;
    const loop = this.loop;
    if (loop !== null && from < loop.end && to >= loop.end) {
      this.hear(from, loop.end, 0);
      this.hear(loop.start, loop.start + to - loop.end, loop.end - from);
      this.t = loop.start + to - loop.end;
    } else {
      this.hear(from, to, 0);
      this.t = to;
    }
    this.elapsed += STEP;
    this.nav.tick();
    this.ticker.fn?.();
    await settle();
  }

  async playUntil(songTime: number, maxSteps = 400): Promise<void> {
    for (let i = 0; i < maxSteps && Math.abs(this.t - songTime) > 1e-9; i++) await this.step();
  }

  /** Pause, `await runner.seek` (worker latency passes meanwhile), the engine's preroll, play. */
  async seek(songTime: number): Promise<void> {
    this.isPlaying = false;
    let done = false;
    const seeking = this.runner.seek(songTime).then(() => (done = true));
    while (!done) {
      this.nav.tick();
      this.elapsed += STEP;
      await settle();
    }
    await seeking;
    this.t = songTime;
    this.elapsed += 1; // the engine's preroll
    this.isPlaying = true;
    this.runner.start();
  }

  /** Starts a preset change without waiting for it; the reply comes with the worker latency. */
  change(walk: WalkAssignment, ids: number[], latency: number): Promise<TransitionOutcome> {
    this.nav.transLatency = latency;
    return transitionWalk(this.nav, this.feeder, walk, maskOnly(100, ids), {});
  }
}

describe("planner coverage: scripted playback with walk, preset changes, loop and seeks", () => {
  it("plans every heard note's (point, pitch) at least 1 s before it plays", async () => {
    const pb = new Playback();
    pb.nav.latency = 1;
    pb.t = -10;
    const opening = pb.feeder.open({ start: 3 }, BEATS, 0);
    pb.nav.tick();
    const walk = await opening;
    pb.tracks.setAssignment(0, walk);
    pb.tracks.duplicate(1, randomNoteAssignment(maskOnly(100, [40, 41, 42, 43, 44]), 9, 3));
    await pb.seek(0);
    await pb.playUntil(12);
    const first = pb.change(walk, [77, 78, 79, 80], 2);
    await pb.playUntil(20);
    expect(await first).toBe("transitioned");
    await pb.seek(34);
    await pb.playUntil(38);
    pb.loop = { start: 40, end: 46 };
    await pb.playUntil(44.5);
    for (let pass = 0; pass < 2; pass++) await pb.step(); // into the second pass
    const looped = pb.change(walk, [20, 21, 22], 3);
    for (let i = 0; i < 24 * 3; i++) await pb.step(); // three more passes
    expect(await looped).toBe("transitioned");
    const loopUnits = Array.from({ length: 12 }, (_, i) => pointAt(walk, 80 + i, 0, 0));
    expect(loopUnits.every((p) => p >= 20 && p <= 22), `loop units ${loopUnits}`).toBe(true);
    await pb.playUntil(42); // nothing past the loop end is planned while looping: clear it well before the end
    pb.loop = null;
    pb.runner.replan();
    await pb.playUntil(52);
    await pb.seek(8);
    await pb.playUntil(10);
    const late = pb.change(walk, [60, 61], 12); // replies 3 s later, past the 2 s lead
    await pb.playUntil(20);
    expect(await late).toBe("transitioned");
    expect(pb.failures.slice(0, 5)).toEqual([]);
    expect(pb.checked).toBeGreaterThan(400);
    expect(pointAt(walk, BEATS.indexAt(19), 0, 0)).toBeGreaterThanOrEqual(60); // walking in the last preset
  });
});

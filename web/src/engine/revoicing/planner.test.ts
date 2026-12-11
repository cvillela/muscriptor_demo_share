import { describe, expect, it } from "vitest";
import { samplePitch, type PitchPolicy } from "../audio/pitch-map";
import type { EngineNote, PointInfo } from "../audio/types";
import { maskOnly } from "../navigation/mask";
import { randomNoteAssignment } from "./assignments";
import { FakeNav } from "./fake-nav";
import { pathAssignment } from "./paths";
import { Planner } from "./planner";
import { RevoicingResolver } from "./resolver";
import { TrackModel } from "./tracks";
import { unitMap, type BeatGrid } from "./units";
import { WalkFeeder } from "./walk-feed";

const POLICY: PitchPolicy = { outOfRange: "octave-fold", unknownRange: "assume-full" };
const POINTS: PointInfo[] = Array.from({ length: 100 }, (_, i) =>
  ({ isDrum: false, rangeLow: 36 + (i % 12), rangeHigh: 84, homePitch: 60 }));
const GRID: BeatGrid = {
  beats: Array.from({ length: 121 }, (_, i) => i * 0.5),
  downbeats: Array.from({ length: 31 }, (_, i) => i * 2),
};

/** Two tracks, a note every 0.25 s for `seconds` seconds, pitches moving. */
function song(seconds: number): EngineNote[] {
  const notes: EngineNote[] = [];
  for (let k = 0; k * 0.25 < seconds; k++) {
    for (const track of [0, 1]) notes.push({ start: k * 0.25, end: k * 0.25 + 0.2, pitch: 30 + ((k * 7 + track) % 60), track });
  }
  return notes;
}

function world(notes: EngineNote[], loopTailS?: number) {
  const nav = new FakeNav(100);
  nav.stepDelay = 2;
  const feeder = new WalkFeeder(nav, { batch: 8 });
  const resolver = new RevoicingResolver();
  const sink = { addChannel: () => {}, removeChannel: () => {} };
  const tracks = new TrackModel({
    sink, resolver, points: POINTS, compatibility: "any", tracks: [{ track: 0, isDrum: false }, { track: 1, isDrum: false }],
    initial: (t) => ({ kind: "static", point: t.track }), onRelease: (a) => a.kind === "walk" && feeder.close(a),
  });
  const planner = new Planner({ notes, channels: tracks, resolver, points: POINTS, policy: POLICY, feeder, ...(loopTailS === undefined ? {} : { loopTailS }) });
  return { nav, feeder, resolver, tracks, planner };
}

describe("planner", () => {
  it("lists each (point, pitch) once, earliest first, within the horizon", () => {
    const notes = song(20);
    const { planner } = world(notes);
    const plan = planner.run(3);
    const seen = new Set<string>();
    for (let i = 0; i < plan.count; i++) {
      const key = `${plan.points[i]}:${plan.pitches[i]}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      if (i > 0) expect(plan.ahead[i]!).toBeGreaterThanOrEqual(plan.ahead[i - 1]!);
      expect(plan.ahead[i]!).toBeGreaterThanOrEqual(0);
      expect(plan.ahead[i]!).toBeLessThan(planner.horizon);
    }
    const want = new Set(notes.filter((n) => n.start >= 3 && n.start < 11)
      .map((n) => `${n.track}:${samplePitch(POINTS[n.track]!, n.pitch, POLICY)}`));
    expect(seen).toEqual(want);
  });

  it("wraps the window around a loop", () => {
    const { planner } = world(song(20), 0);
    const plan = planner.run(5, { start: 4, end: 6 });
    const ahead = Array.from(plan.ahead.subarray(0, plan.count));
    expect(Math.max(...ahead)).toBeLessThan(3); // 1 s to the loop end + one 2 s pass
    expect(plan.count).toBe(16); // 8 notes per track inside [4, 6), each pitch once
  });

  it("wraps from before the loop too: nothing past the loop end is fetched", () => {
    const { planner } = world(song(20), 0);
    const plan = planner.run(1, { start: 4, end: 6 });
    const ahead = Array.from(plan.ahead.subarray(0, plan.count));
    expect(Math.max(...ahead)).toBeLessThan(5); // [1, 6) then the loop again; never 6 s or later
    const linear = world(song(20)).planner.run(1);
    expect(plan.count).toBeLessThan(linear.count);
  });

});

describe("planner loop tail", () => {
  it("plans a tail past the loop end, so clearing the loop 0.5 s before it finds the next notes planned", () => {
    const notes = song(20);
    const { planner } = world(notes);
    const plan = planner.run(5.5, { start: 4, end: 6 });
    const planned = new Set(Array.from({ length: plan.count }, (_, i) => `${plan.points[i]}:${plan.pitches[i]}`));
    const next = notes.filter((n) => n.start >= 6 && n.start < 6.5); // the notes the cleared loop plays next
    expect(next.length).toBeGreaterThan(0);
    for (const n of next) expect(planned.has(`${n.track}:${samplePitch(POINTS[n.track]!, n.pitch, POLICY)}`)).toBe(true);
    const none = world(notes, 0).planner.run(5.5, { start: 4, end: 6 });
    expect(none.count).toBeLessThan(plan.count);
  });

  it("covers duplicates and random-note picks per channel", () => {
    const { planner, tracks, resolver } = world(song(4));
    tracks.setAssignment(1, randomNoteAssignment(maskOnly(100, [50, 60, 70, 80]), 5, 4));
    tracks.duplicate(0, pathAssignment(Int32Array.of(20, 21, 22), unitMap({ kind: "beat" }, GRID), 0));
    const plan = planner.run(0);
    const planned = new Set(Array.from({ length: plan.count }, (_, i) => `${plan.points[i]}:${plan.pitches[i]}`));
    song(4).forEach((n, i) => {
      for (const ch of tracks.channelsFor(n.track)) {
        const p = resolver.pointFor(ch, i, n.start);
        expect(planned.has(`${p}:${samplePitch(POINTS[p]!, n.pitch, POLICY)}`)).toBe(true);
      }
    });
  });
});

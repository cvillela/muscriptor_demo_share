// Preload planning. For the playhead and a horizon (default 8 s) it lists the (point, sample pitch)
// pairs the notes ahead will play, through the same resolver and pitch map the scheduler uses, in time
// order and deduplicated, with how far ahead each is first needed. A loop wraps the window (nothing past
// the loop end is fetched while playback is before it, except a short tail, `loopTailS`, so clearing the
// loop never makes the next notes late). It also keeps
// every walk's buffer a further horizon ahead of the window, so a walk node is known long before the
// window reaches it. Output arrays are reused: a pass allocates nothing once they have grown.
import { samplePitch, type PitchPolicy } from "../audio/pitch-map";
import { lowerBound } from "../audio/scheduler";
import type { EngineNote, PointInfo } from "../audio/types";
import type { Assignment } from "./assignments";
import type { RevoicingResolver } from "./resolver";
import type { WalkFeeder } from "./walk-feed";

/** Seconds of song ahead of the playhead whose samples are planned. */
export const HORIZON_DEFAULT = 8;
/** Seconds past the loop end that are also planned while a loop is active. */
export const LOOP_TAIL_DEFAULT = 1;

export interface LoopRange {
  readonly start: number;
  readonly end: number;
}

/** Channels per track: TrackModel satisfies it. */
export interface ChannelIndex {
  channelsFor(track: number): readonly number[];
}

export interface PlannerInput {
  readonly notes: readonly EngineNote[];
  readonly channels: ChannelIndex;
  readonly resolver: RevoicingResolver;
  readonly points: readonly PointInfo[];
  readonly policy: PitchPolicy;
  readonly feeder?: WalkFeeder;
  readonly horizon?: number;
  /** Seconds past an active loop's end to plan as well (default 1). */
  readonly loopTailS?: number;
}

/** The planned pairs: entries [0, count) of the arrays, earliest first. */
export interface Plan {
  count: number;
  points: Int32Array;
  pitches: Int32Array;
  /** Seconds of playback until the pair is first needed. */
  ahead: Float64Array;
}

export class Planner {
  readonly horizon: number;
  readonly loopTailS: number;
  readonly plan: Plan = {
    count: 0, points: new Int32Array(256), pitches: new Int32Array(256), ahead: new Float64Array(256),
  };
  private readonly seen = new Set<number>();
  private walkUntil = 0;
  private firstEnd = 0;
  private rest = 0;
  private windowEnd = 0;
  private pending: Promise<void>[] | null = null;

  constructor(private readonly input: PlannerInput) {
    this.horizon = input.horizon ?? HORIZON_DEFAULT;
    if (!(this.horizon > 0)) throw new RangeError("horizon must be > 0");
    this.loopTailS = input.loopTailS ?? LOOP_TAIL_DEFAULT;
    if (!(this.loopTailS >= 0)) throw new RangeError("loopTailS must be >= 0");
  }

  /** Plans from `playhead` (song seconds) into `this.plan`, asking walks for more steps as needed. */
  run(playhead: number, loop: LoopRange | null = null): Plan {
    this.plan.count = 0;
    this.seen.clear();
    this.window(playhead, loop);
    this.feedWalks(this.windowEnd + this.horizon);
    this.segment(playhead, this.firstEnd, -playhead);
    if (loop !== null && this.rest > 0) {
      this.segment(loop.start, loop.start + this.rest, this.firstEnd - playhead - loop.start);
    }
    // The tail past the loop end, so clearing the loop mid-pass finds the next notes already planned.
    if (loop !== null && playhead < loop.end && this.loopTailS > 0) {
      this.segment(loop.end, loop.end + this.loopTailS, -playhead);
    }
    return this.plan;
  }

  /** Resolves once every walk covers the window planned from `playhead` (used before seeking). */
  ensureWalks(playhead: number, loop: LoopRange | null = null): Promise<unknown> {
    this.window(playhead, loop);
    this.pending = [];
    this.feedWalks(this.windowEnd + this.horizon);
    const all = Promise.all(this.pending);
    this.pending = null;
    return all;
  }

  /**
   * The window: [playhead, firstEnd), then, when a loop wraps inside the horizon, [loop.start,
   * loop.start + rest) (at most one whole loop pass: later passes repeat the same pairs).
   */
  private window(playhead: number, loop: LoopRange | null): void {
    // Like the audio engine's clock: playback before the loop end wraps at it, wherever the playhead started.
    const wrap = loop !== null && playhead < loop.end;
    this.firstEnd = wrap ? Math.min(playhead + this.horizon, loop.end) : playhead + this.horizon;
    this.rest = wrap ? Math.min(this.horizon - (this.firstEnd - playhead), loop.end - loop.start) : 0;
    this.windowEnd = this.rest > 0 ? Math.max(this.firstEnd, loop!.start + this.rest) : this.firstEnd;
  }

  private feedWalks(until: number): void {
    if (this.input.feeder === undefined) return;
    this.walkUntil = until;
    this.input.resolver.forEach(this.feedOne);
  }

  private readonly feedOne = (a: Assignment): void => {
    if (a.kind !== "walk") return;
    const p = this.input.feeder!.ensure(a, a.units.indexAt(this.walkUntil));
    this.pending?.push(p);
  };

  /** Adds the pairs of notes starting in [from, to); ahead = note.start + offset. */
  private segment(from: number, to: number, offset: number): void {
    const { notes, channels, resolver, points, policy } = this.input;
    for (let i = lowerBound(notes, from); i < notes.length && notes[i]!.start < to; i++) {
      const note = notes[i]!;
      // Muted and solo-excluded channels too: the audio engine plays them at gain 0 so unmuting is instant.
      const list = channels.channelsFor(note.track);
      for (let c = 0; c < list.length; c++) {
        const point = resolver.pointFor(list[c]!, i, note.start);
        const info = points[point];
        if (info === undefined) continue;
        const pitch = samplePitch(info, note.pitch, policy);
        if (pitch !== null) this.add(point, pitch, note.start + offset);
      }
    }
  }

  private add(point: number, pitch: number, ahead: number): void {
    const key = point * 256 + pitch;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const plan = this.plan;
    if (plan.count === plan.points.length) this.grow();
    plan.points[plan.count] = point;
    plan.pitches[plan.count] = pitch;
    plan.ahead[plan.count] = ahead;
    plan.count++;
  }

  private grow(): void {
    const plan = this.plan;
    const size = plan.points.length * 2;
    const points = new Int32Array(size);
    const pitches = new Int32Array(size);
    const ahead = new Float64Array(size);
    points.set(plan.points);
    pitches.set(plan.pitches);
    ahead.set(plan.ahead);
    plan.points = points;
    plan.pitches = pitches;
    plan.ahead = ahead;
  }
}

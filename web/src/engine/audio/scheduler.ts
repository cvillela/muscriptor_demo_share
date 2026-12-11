// The look-ahead scheduler. Each tick schedules every note starting between the last scheduled horizon
// and now + look-ahead, exactly once, through a cursor over the sorted notes (binary search on re-anchor
// and on each loop pass). A second walker runs further ahead and only prefetches samples.
import type { Transport } from "./clock";
import type { AudioPort } from "./context";
import type { Mixer } from "./mixer";
import { samplePitch, type PitchPolicy } from "./pitch-map";
import type { SamplerCache } from "./sampler-cache";
import type { EngineNote, LoopWrap, PointInfo, Resolver } from "./types";
import type { VoicePool } from "./voice";

export interface SchedulerOptions {
  /** Notes starting within this many seconds of now get scheduled. */
  readonly lookahead?: number;
  /** A note up to this late (timer ran late) still plays, at once; later ones are skipped. */
  readonly lateTolerance?: number;
  /** Seconds ahead of now whose samples get prefetched (0 disables). */
  readonly prefetchHorizon?: number;
  /** Notes crossing the loop end: released at the wrap (as DAWs do) or left to ring. */
  readonly loopWrap?: LoopWrap;
}

export interface SchedulerDeps {
  readonly port: AudioPort;
  readonly transport: Transport;
  readonly mixer: Mixer;
  readonly voices: VoicePool;
  readonly cache: SamplerCache;
  readonly resolver: Resolver;
  readonly points: readonly PointInfo[];
  readonly policy: PitchPolicy;
}

/** First index whose note starts at or after `time`. */
export function lowerBound(notes: readonly EngineNote[], time: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.start < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Walks the notes along the transport's context-time horizon, visiting each note once per pass. */
export class NoteWalker {
  notes: readonly EngineNote[] = [];
  horizon = 0;
  private epoch = -1;
  private pass = -1;
  private cursor = 0;

  constructor(
    private readonly transport: Transport,
    private readonly visit: (index: number, offset: number) => void,
  ) {}

  advance(ctxTo: number): void {
    const t = this.transport;
    if (t.epoch !== this.epoch) {
      this.epoch = t.epoch;
      this.horizon = t.anchorTime;
      this.pass = -1;
    }
    if (ctxTo <= this.horizon) return;
    t.forEachSegment(this.horizon, ctxTo, this.segment);
    this.horizon = ctxTo;
  }

  private readonly segment = (songFrom: number, songTo: number, offset: number, pass: number) => {
    if (pass !== this.pass) {
      this.pass = pass;
      this.cursor = lowerBound(this.notes, songFrom);
    }
    const notes = this.notes;
    while (this.cursor < notes.length && notes[this.cursor]!.start < songTo) {
      this.visit(this.cursor++, offset);
    }
  };
}

export class Scheduler {
  lateNotes = 0;
  missedDeadline = 0;
  outOfRange = 0;
  private notes: readonly EngineNote[] = [];
  private readonly player: NoteWalker;
  private readonly prefetcher: NoteWalker;
  private readonly lookahead: number;
  private readonly lateTolerance: number;
  private readonly horizonAhead: number;
  private readonly cutAtWrap: boolean;

  constructor(private readonly deps: SchedulerDeps, options: SchedulerOptions = {}) {
    this.lookahead = options.lookahead ?? 0.15;
    this.lateTolerance = options.lateTolerance ?? 0.02;
    this.horizonAhead = Math.max(options.prefetchHorizon ?? 3, this.lookahead);
    this.cutAtWrap = (options.loopWrap ?? "release") === "release";
    this.player = new NoteWalker(deps.transport, (i, offset) => this.playNote(i, offset));
    this.prefetcher = new NoteWalker(deps.transport, (i, offset) => this.prefetchNote(i, offset));
  }

  setNotes(notes: readonly EngineNote[]): void {
    for (let i = 1; i < notes.length; i++) {
      if (notes[i]!.start < notes[i - 1]!.start) throw new Error("notes must be sorted by start");
    }
    this.notes = notes;
    this.player.notes = notes;
    this.prefetcher.notes = notes;
  }

  /** Context time up to which notes are scheduled. */
  get scheduledUntil(): number {
    return this.player.horizon;
  }

  tick(): void {
    if (!this.deps.transport.isPlaying) return;
    const now = this.deps.port.currentTime;
    if (this.horizonAhead > this.lookahead) this.prefetcher.advance(now + this.horizonAhead);
    this.player.advance(now + this.lookahead);
  }

  /** Calls `fn` for each (point, sample pitch) the notes in [songFrom, songTo) need, all channels. */
  forEachSample(songFrom: number, songTo: number, fn: (point: number, pitch: number) => void): void {
    const notes = this.notes;
    for (let i = lowerBound(notes, songFrom); i < notes.length && notes[i]!.start < songTo; i++) {
      for (const ch of this.deps.mixer.channelsFor(notes[i]!.track)) {
        const point = this.deps.resolver.pointFor(ch.id, i, notes[i]!.start);
        const info = this.deps.points[point];
        const pitch = info === undefined ? null : samplePitch(info, notes[i]!.pitch, this.deps.policy);
        if (pitch !== null) fn(point, pitch);
      }
    }
  }

  private playNote(index: number, offset: number): void {
    const { port, mixer, voices, cache, resolver, points, policy, transport } = this.deps;
    const note = this.notes[index]!;
    const now = port.currentTime;
    const when = note.start + offset;
    const channels = mixer.channelsFor(note.track);
    if (when < now - this.lateTolerance) {
      this.missedDeadline += channels.length;
      return;
    }
    const startAt = when < now ? now : when;
    // Context time of this pass's loop wrap (Infinity when not looping or not cutting).
    const cut = this.cutAtWrap ? transport.wrapTime + offset : Infinity;
    // Muted and solo-excluded channels play too, at gain 0, so unmute and solo sound at once.
    for (const ch of channels) {
      const point = resolver.pointFor(ch.id, index, note.start);
      const info = points[point];
      if (info === undefined) continue;
      const pitch = samplePitch(info, note.pitch, policy);
      if (pitch === null) {
        this.outOfRange++;
        continue;
      }
      const buffer = cache.get(point, pitch);
      if (buffer === null) {
        this.lateNotes++;
        cache.prefetch(point, pitch, now);
        continue;
      }
      const end = info.isDrum
        ? (startAt + buffer.duration > cut ? cut : null)
        : Math.min(note.end + offset, cut);
      voices.start(ch.id, mixer.input(ch.id)!, buffer, startAt, end);
    }
  }

  private prefetchNote(index: number, offset: number): void {
    const { mixer, cache, resolver, points, policy } = this.deps;
    const note = this.notes[index]!;
    for (const ch of mixer.channelsFor(note.track)) {
      const point = resolver.pointFor(ch.id, index, note.start);
      const info = points[point];
      const pitch = info === undefined ? null : samplePitch(info, note.pitch, policy);
      if (pitch !== null) cache.prefetch(point, pitch, note.start + offset);
    }
  }
}

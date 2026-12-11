// The transport: the one clock. Song time is derived from the AudioContext's time through anchors
// (context time <-> song time, plus the loop in force), so it never drifts. Loops are pure arithmetic.
// A loop change while playing takes effect at a future anchor; older anchors keep serving the times
// before it (anchors.ts), so the playhead never jumps or stalls, even while a loop handle is dragged.
import { AnchorRing, songAt, wraps, type Anchor } from "./anchors";
import type { AudioPort } from "./context";

/** Seconds of past anchors kept for queries behind the clock (songTimeForDisplay). */
const KEEP_PAST = 1;

/** Called per contiguous stretch of song time; context time = song time + offset. */
export type SegmentFn = (songFrom: number, songTo: number, offset: number, pass: number) => void;

export class Transport {
  private playing = false;
  private pausedAt = 0;
  private readonly anchors = new AnchorRing();
  /** Bumped by every re-anchor, so walkers over the notes know to re-seek. */
  epoch = 0;

  constructor(private readonly port: AudioPort) {}

  /** The newest anchor: the one the scheduler walks. */
  private get cur(): Anchor {
    return this.anchors.last;
  }

  get isPlaying(): boolean {
    return this.playing;
  }
  /** Context time at which the current anchor starts (first schedulable instant). */
  get anchorTime(): number {
    return this.cur.ctx;
  }
  get isLooping(): boolean {
    return this.cur.looping;
  }
  get loop(): { start: number; end: number } | null {
    return this.cur.looping ? { start: this.cur.loopStart, end: this.cur.loopEnd } : null;
  }
  /** Song time at which the current anchor wraps back to the loop start, or Infinity. */
  get wrapTime(): number {
    return this.playing && wraps(this.cur) ? this.cur.loopEnd : Infinity;
  }

  /** Starts playing from the paused position; song time `pausedAt` sounds at context time `atCtx`. */
  play(atCtx: number): void {
    this.hardAnchor(atCtx, this.pausedAt);
    this.playing = true;
  }

  /** Stops at the current song time and returns it. */
  pause(): number {
    this.pausedAt = this.songTime();
    this.playing = false;
    this.anchors.collapse();
    this.epoch++;
    return this.pausedAt;
  }

  /** Moves to `songTime`. While playing, it sounds at context time `atCtx`. */
  seek(songTime: number, atCtx: number): void {
    this.pausedAt = Math.max(0, songTime);
    if (this.playing) this.hardAnchor(atCtx, this.pausedAt);
    else this.epoch++;
  }

  /**
   * Sets the loop region (null clears it). While playing, the change takes effect at `atCtx` (the end
   * of what is already scheduled): notes already scheduled stay valid and the playhead is continuous.
   */
  setLoop(region: { start: number; end: number } | null, atCtx: number): void {
    if (region !== null && !(region.end > region.start && region.start >= 0)) {
      throw new RangeError(`bad loop region ${region.start}..${region.end}`);
    }
    const looping = region !== null;
    const loopStart = region?.start ?? 0;
    const loopEnd = region?.end ?? 0;
    let a: Anchor;
    if (this.playing) {
      // Keep a second of past anchors: the display time trails the clock by the output latency.
      this.anchors.prune(this.port.currentTime - KEEP_PAST);
      const at = Math.max(atCtx, this.cur.ctx);
      const song = this.songTimeAt(at);
      a = this.anchors.push(at);
      a.song = song;
    } else {
      a = this.cur;
    }
    a.looping = looping;
    a.loopStart = loopStart;
    a.loopEnd = loopEnd;
    this.epoch++;
  }

  songTimeAt(ctxTime: number): number {
    if (!this.playing) return this.pausedAt;
    return songAt(this.anchors.at(ctxTime), ctxTime);
  }

  /** Song time for scheduling: what the graph is rendering now. */
  songTime(): number {
    return this.songTimeAt(this.port.currentTime);
  }

  /** Song time the listener hears now, after output latency. Visuals use this. */
  songTimeForDisplay(): number {
    const port = this.port;
    const ts = port.outputTimestamp();
    const heard =
      ts !== null
        ? ts.contextTime + (port.nowMs() - ts.performanceTime) / 1000
        : port.currentTime - port.outputLatency;
    return this.songTimeAt(Math.min(heard, port.currentTime));
  }

  /**
   * Splits the context-time window [ctxFrom, ctxTo) of the current anchor into stretches of song time,
   * one per loop pass. No allocation: `fn` is called once per stretch.
   */
  forEachSegment(ctxFrom: number, ctxTo: number, fn: SegmentFn): void {
    if (!this.playing) return;
    const a = this.cur;
    const offset0 = a.ctx - a.song;
    let u = Math.max(ctxFrom, a.ctx) - offset0;
    const uEnd = ctxTo - offset0;
    if (!wraps(a)) {
      if (u < uEnd) fn(u, uEnd, offset0, 0);
      return;
    }
    const len = a.loopEnd - a.loopStart;
    let pass = u < a.loopEnd ? 0 : Math.floor((u - a.loopEnd) / len) + 1;
    while (u < uEnd) {
      const shift = pass * len;
      const segEnd = Math.min(uEnd, a.loopEnd + shift);
      if (segEnd > u) fn(u - shift, segEnd - shift, offset0 + shift, pass);
      u = segEnd;
      pass++;
    }
  }

  private hardAnchor(atCtx: number, songTime: number): void {
    const a = this.anchors.collapse(); // keeps the loop in force
    a.ctx = atCtx;
    a.song = songTime;
    this.epoch++;
  }

  /** Anchors alive (for tests and diagnostics). */
  get anchorCount(): number {
    return this.anchors.size;
  }
}

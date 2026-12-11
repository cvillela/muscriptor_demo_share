// The audio engine's own input types. The engine does not read the data contract: the data loaders adapt the
// contract's song and point tables to these.

/** One note to play. Times are song seconds. A song's notes are sorted by `start`. */
export interface EngineNote {
  readonly start: number;
  readonly end: number;
  /** MIDI pitch 0-127 as transcribed (for drums, the General MIDI drum note). */
  readonly pitch: number;
  /** Index of the transcribed track the note belongs to. */
  readonly track: number;
}

/** What the engine needs to know about one point (one instrument sound) of the map. */
export interface PointInfo {
  readonly isDrum: boolean;
  /** Lowest and highest rendered pitch, inclusive (every semitone in between is rendered). */
  readonly rangeLow: number;
  readonly rangeHigh: number;
  /** The pitch the point's sound is filed under; a drum point's single sample. */
  readonly homePitch: number;
}

/**
 * Where encoded sample bytes come from. Codec and packing stay
 * behind this interface. `signal` aborts a request that became irrelevant.
 */
export interface SampleSource {
  load(point: number, pitch: number, signal: AbortSignal): Promise<ArrayBuffer>;
}

/**
 * Which point plays a note. `channel` is the mixer channel id: an original track's channel id is its
 * track index; a duplicated track gets a new channel id over the same notes.
 */
export interface Resolver {
  pointFor(channel: number, noteIndex: number, time: number): number;
}

/** What to do with a melodic note outside a point's rendered range (no pitch shifting). */
export type OutOfRange = "octave-fold" | "skip";

/** Notes still sounding when a loop wraps: released with the normal fade, or left to ring. */
export type LoopWrap = "release" | "ring";

/** Contract 01 writes 255 in range_low, range_high and home_pitch when they are unknown. */
export const UNKNOWN_PITCH = 255;

/**
 * How to treat a melodic point whose range is unknown: assume every pitch 0-127 is rendered, or only
 * its home pitch (then out-of-range handling applies). Which one fits depends on the rendering work.
 */
export type UnknownRange = "assume-full" | "home-only";

/**
 * Calls `fn` about every `intervalMs` until stopped. Main-thread timers are throttled in background
 * tabs, so the browser may use a Worker-based source (`ticker.ts`).
 */
export interface TickSource {
  start(fn: () => void, intervalMs: number): void;
  /** Pauses ticking; `start` may be called again. */
  stop(): void;
  /** Frees the source for good (e.g. ends its Worker). */
  dispose?(): void;
}

/** Counters for debugging and the demo's diagnostics. All are cumulative except bytes and voices. */
export interface EngineStats {
  /** Sample cache hits and misses (a miss is a lookup that found no decoded buffer). */
  readonly hits: number;
  readonly misses: number;
  /** Decoded bytes held by the sample cache (length x channels x 4). */
  readonly bytes: number;
  /** Notes skipped because their buffer was not decoded in time (never played late). */
  readonly lateNotes: number;
  /** Notes skipped because the timer ran too late to start them on time (e.g. a stalled tab). */
  readonly missedDeadline: number;
  /** Melodic notes skipped because the point has no octave of their pitch class in range. */
  readonly outOfRange: number;
  readonly evictions: number;
  readonly failures: number;
  readonly activeVoices: number;
}

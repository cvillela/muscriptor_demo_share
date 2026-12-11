// Inputs and options of the audio engine facade (engine.ts).
import type { AudioPort } from "./context";
import type { MixerOptions } from "./mixer";
import type { CacheOptions, CacheStats } from "./sampler-cache";
import type { SchedulerOptions } from "./scheduler";
import type {
  EngineNote, EngineStats, OutOfRange, PointInfo, Resolver, SampleSource, TickSource, UnknownRange,
} from "./types";
import type { VoiceOptions } from "./voice";

export interface AudioEngineOptions
  extends SchedulerOptions, VoiceOptions, MixerOptions, CacheOptions {
  readonly outOfRange?: OutOfRange;
  readonly unknownRange?: UnknownRange;
  /** Scheduler timer period, ms. */
  readonly tickMs?: number;
  /** Delay between a start request and the first sound, so the first notes are sample-accurate. */
  readonly startDelay?: number;
  /** Seconds of song whose samples play() and seek() fetch before starting the clock. */
  readonly prerollWindow?: number;
  /** The preroll gives up waiting after this long and starts anyway. */
  readonly prerollTimeoutMs?: number;
}

export interface AudioEngineInput {
  readonly port: AudioPort;
  readonly source: SampleSource;
  readonly points: readonly PointInfo[];
  readonly resolver: Resolver;
  /** Defaults to setInterval; the browser should pass `workerTicker()` (background tabs). */
  readonly ticker?: TickSource;
  /** Promise-based delay, injectable for tests. */
  readonly wait?: (ms: number) => Promise<void>;
  /** Called when playback reaches the end of the song (outside a loop) and stops. */
  readonly onEnded?: () => void;
  readonly options?: AudioEngineOptions;
}

export interface SampleRequest {
  readonly point: number;
  readonly pitch: number;
}

export interface LoopRegion {
  readonly start: number;
  readonly end: number;
}

/** The distinct tracks of a song, ascending, and the end of its last note. */
export function songShape(notes: readonly EngineNote[]): { tracks: number[]; end: number } {
  const tracks = new Set<number>();
  let end = 0;
  for (const n of notes) {
    tracks.add(n.track);
    end = Math.max(end, n.end);
  }
  return { tracks: [...tracks].sort((a, b) => a - b), end };
}

/** Flattens the cache and scheduler counters into EngineStats. */
export function engineStats(
  c: CacheStats,
  s: { lateNotes: number; missedDeadline: number; outOfRange: number },
  activeVoices: number,
): EngineStats {
  return {
    hits: c.hits, misses: c.misses, bytes: c.bytes, evictions: c.evictions, failures: c.failures,
    lateNotes: s.lateNotes, missedDeadline: s.missedDeadline, outOfRange: s.outOfRange, activeVoices,
  };
}

/**
 * The loop region both the clock and the original recording use: clamped to [0, limit], where limit is
 * the recording's length when there is one (its buffer cannot loop past its end), else the song's.
 * Null when nothing of it is left.
 */
export function clampLoop(region: LoopRegion | null, limit: number): LoopRegion | null {
  if (region === null) return null;
  const start = Math.max(0, region.start);
  const end = Math.min(region.end, limit);
  return end > start ? { start, end } : null;
}

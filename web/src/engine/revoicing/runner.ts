// Runs the planner while the song plays: every `intervalMs` (default 250 ms) it plans from the playhead
// and hands each pair to the audio engine's sampler cache with its due time in context seconds (now + how far
// ahead it plays), so the cache orders it against the scheduler's own requests. It stops when playback
// pauses (or on `stop`); `seek` re-plans at the new position and waits until the walks cover it, so a
// caller can await it before starting playback there.
import { intervalTicker } from "../audio/ticker";
import type { TickSource } from "../audio/types";
import type { LoopRange, Planner } from "./planner";

/** Milliseconds between planner passes. */
export const RUNNER_INTERVAL_MS = 250;

/** The slice of the audio engine's Transport the runner reads. */
export interface PlaybackClock {
  readonly isPlaying: boolean;
  songTime(): number;
  readonly loop: LoopRange | null;
}

/** the audio engine's SamplerCache satisfies it. */
export interface PrefetchSink {
  prefetch(point: number, pitch: number, due: number): void;
}

export interface RunnerInput {
  readonly planner: Planner;
  readonly sink: PrefetchSink;
  readonly clock: PlaybackClock;
  /** The AudioContext's current time (the cache's due-time scale). */
  readonly contextTime: () => number;
  readonly ticker?: TickSource;
  readonly intervalMs?: number;
}

export class PlanRunner {
  /** Planner passes run so far (diagnostics). */
  passes = 0;
  private readonly ticker: TickSource;
  private readonly intervalMs: number;
  private running = false;
  /** Started before the clock (e.g. during the engine's preroll): wait for it instead of stopping. */
  private sawPlaying = false;

  constructor(private readonly input: RunnerInput) {
    this.ticker = input.ticker ?? intervalTicker();
    this.intervalMs = input.intervalMs ?? RUNNER_INTERVAL_MS;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Starts the timer (call when playback starts) and plans at once. */
  start(): void {
    if (!this.running) {
      this.running = true;
      this.sawPlaying = false;
      this.ticker.start(this.tick, this.intervalMs);
    }
    this.replan();
  }

  /** Stops the timer (playback paused). */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.ticker.stop();
  }

  /** Plans from the clock's playhead now (e.g. after an assignment or a transition changed). */
  replan(): void {
    this.planFrom(this.input.clock.songTime());
  }

  /** Plans from `songTime`, waits for the walks to cover it, then plans again with their new nodes. */
  async seek(songTime: number): Promise<void> {
    const loop = this.input.clock.loop;
    this.planFrom(songTime);
    await this.input.planner.ensureWalks(songTime, loop);
    this.planFrom(songTime);
  }

  dispose(): void {
    this.stop();
    this.ticker.dispose?.();
  }

  /** Plans while playing; once playback has run and paused, the timer stops itself. */
  private readonly tick = (): void => {
    if (this.input.clock.isPlaying) {
      this.sawPlaying = true;
      this.replan();
    } else if (this.sawPlaying) {
      this.stop();
    }
  };

  private planFrom(songTime: number): void {
    const { planner, sink, clock, contextTime } = this.input;
    const plan = planner.run(songTime, clock.loop);
    const now = contextTime();
    for (let i = 0; i < plan.count; i++) {
      sink.prefetch(plan.points[i]!, plan.pitches[i]!, now + plan.ahead[i]!);
    }
    this.passes++;
  }
}

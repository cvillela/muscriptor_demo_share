// The frozen window of a walk: the units from the playhead to `lead` seconds ahead, in playback order
// (wrapping through the loop like the audio engine's clock does whenever the playhead is before the loop end).
// Their nodes are already planned (or playing), so the walk feeder never rewrites them: whatever arrives
// late lands after the window. Units are inclusive at both ends, so a unit straddling the edge is frozen.
import type { LoopRange } from "./planner";
import type { UnitMap } from "./units";

/** The slice of the audio engine's Transport the feeder reads. */
export interface FeederClock {
  songTime(): number;
  readonly loop: LoopRange | null;
}

/** Seconds ahead of the playhead whose walk nodes never change (planned already). */
export const FREEZE_LEAD_SECONDS = 2;

const EPS = 1e-9;

export class FreezeWindow {
  /** Frozen unit ranges [a1, b1] and [a2, b2] (the second is empty unless the window wraps). */
  a1 = 0;
  b1 = -1;
  a2 = 0;
  b2 = -1;
  /** The last frozen unit in playback order: content after it may change. */
  lastPlayback = -Infinity;
  /** Loop units [loopFirst, loopLast] when the playhead is inside the loop, else loopLast < loopFirst. */
  loopFirst = 0;
  loopLast = -1;

  /** Recomputes the window for `units` at the clock's playhead. */
  update(units: UnitMap, clock: FeederClock | null, lead: number): this {
    this.b2 = -1;
    this.loopLast = -1;
    if (clock === null) {
      this.b1 = -1;
      this.lastPlayback = -Infinity;
      return this;
    }
    const p = clock.songTime();
    const loop = clock.loop;
    this.a1 = units.indexAt(p);
    if (loop === null || p >= loop.end || p + lead < loop.end) {
      this.b1 = units.indexAt(p + lead);
      this.lastPlayback = this.b1;
    } else {
      this.b1 = units.indexAt(loop.end - EPS);
      const rest = Math.min(p + lead - loop.end, loop.end - loop.start - EPS);
      this.a2 = units.indexAt(loop.start);
      this.b2 = units.indexAt(loop.start + rest);
      this.lastPlayback = this.b2;
    }
    if (loop !== null && p >= loop.start && p < loop.end) {
      this.loopFirst = units.indexAt(loop.start);
      this.loopLast = units.indexAt(loop.end - EPS);
    }
    return this;
  }

  has(unit: number): boolean {
    return (unit >= this.a1 && unit <= this.b1) || (unit >= this.a2 && unit <= this.b2);
  }

  /** The highest frozen unit (linear order), or -Infinity. */
  get lastLinear(): number {
    const last = Math.max(this.b1 >= this.a1 ? this.b1 : -Infinity, this.b2 >= this.a2 ? this.b2 : -Infinity);
    return last;
  }

  get inLoop(): boolean {
    return this.loopLast >= this.loopFirst;
  }
}

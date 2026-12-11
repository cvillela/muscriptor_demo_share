// Song time <-> musical unit index. A unit is a beat, a bar or a fixed number of seconds. Beats and bars
// come from the song's beat grid (binary search, no allocation); before the first and past the last grid
// time the nearest interval is extrapolated, so every time has a unit. Without a usable grid (fewer than
// two times) beats and bars fall back to `fallbackSeconds`-long units.

export type Unit =
  | { readonly kind: "beat" }
  | { readonly kind: "bar" }
  | { readonly kind: "seconds"; readonly seconds: number };

/** The song's beat grid, song seconds, ascending. */
export interface BeatGrid {
  readonly beats: ArrayLike<number>;
  readonly downbeats: ArrayLike<number>;
}

/** Unit length used for beats and bars when the song has no beat grid. */
export const FALLBACK_SECONDS = 1;

export interface UnitMap {
  readonly unit: Unit;
  /** Fractional unit position of a song time (unit i spans [i, i + 1)). */
  positionAt(time: number): number;
  /** Index of the unit containing `time` (negative before the first grid time). */
  indexAt(time: number): number;
  /** Song time at which unit `index` starts. */
  timeOf(index: number): number;
}

class SecondsMap implements UnitMap {
  constructor(readonly unit: Unit, private readonly seconds: number) {
    if (!(seconds > 0)) throw new RangeError(`unit length must be > 0 (got ${seconds})`);
  }
  positionAt(time: number): number {
    return time / this.seconds;
  }
  indexAt(time: number): number {
    return Math.floor(time / this.seconds);
  }
  timeOf(index: number): number {
    return index * this.seconds;
  }
}

/** Last i with times[i] <= t, clamped to [0, length - 2] so [i, i + 1] is always an interval. */
function intervalIndex(times: ArrayLike<number>, t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if ((times[mid] as number) <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

class GridMap implements UnitMap {
  private readonly last: number;

  constructor(readonly unit: Unit, private readonly times: ArrayLike<number>) {
    for (let i = 1; i < times.length; i++) {
      if (!((times[i] as number) > (times[i - 1] as number))) throw new RangeError("grid times must ascend");
    }
    this.last = times.length - 1;
  }

  positionAt(time: number): number {
    const i = intervalIndex(this.times, time);
    const a = this.times[i] as number;
    const b = this.times[i + 1] as number;
    return i + (time - a) / (b - a);
  }

  indexAt(time: number): number {
    return Math.floor(this.positionAt(time));
  }

  timeOf(index: number): number {
    const times = this.times;
    if (index <= 0) return (times[0] as number) + index * ((times[1] as number) - (times[0] as number));
    if (index >= this.last) {
      const step = (times[this.last] as number) - (times[this.last - 1] as number);
      return (times[this.last] as number) + (index - this.last) * step;
    }
    return times[index] as number;
  }
}

/** The unit map for `unit` over `grid` (or seconds when the grid is missing or too short). */
export function unitMap(unit: Unit, grid: BeatGrid | null = null, fallbackSeconds = FALLBACK_SECONDS): UnitMap {
  if (unit.kind === "seconds") return new SecondsMap(unit, unit.seconds);
  const times = grid === null ? null : unit.kind === "beat" ? grid.beats : grid.downbeats;
  if (times === null || times.length < 2) return new SecondsMap(unit, fallbackSeconds);
  return new GridMap(unit, times);
}

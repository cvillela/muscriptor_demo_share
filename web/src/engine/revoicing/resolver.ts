// the audio engine's Resolver over assignments, keyed by mixer channel id, so each duplicate of a track has its
// own assignment. pointFor is called by the scheduler for every note: one Map lookup, at most one binary
// search over the beat grid, no allocation.
import type { Resolver } from "../audio/types";
import { pointAt, usesUnits, type Assignment } from "./assignments";

/** What pointFor returns for a channel without an assignment (the scheduler then skips the note). */
export const NO_POINT = -1;

export class RevoicingResolver implements Resolver {
  private readonly table = new Map<number, Assignment>();

  set(channel: number, assignment: Assignment): void {
    this.table.set(channel, assignment);
  }

  get(channel: number): Assignment | undefined {
    return this.table.get(channel);
  }

  delete(channel: number): void {
    this.table.delete(channel);
  }

  /** Calls `fn` for every (channel, assignment) pair. */
  forEach(fn: (assignment: Assignment, channel: number) => void): void {
    this.table.forEach(fn);
  }

  pointFor(channel: number, noteIndex: number, time: number): number {
    const a = this.table.get(channel);
    if (a === undefined) return NO_POINT;
    const unit = usesUnits(a) ? a.units.indexAt(time) : 0;
    return pointAt(a, unit, channel, noteIndex);
  }
}

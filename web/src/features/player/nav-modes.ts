// Walk and A to B over the navigation graph (navigation worker, re-voicing assignments), starting at the playhead.
//   walk  the walk feeder appends one sound per step (beat or bar), always ahead of the playhead;
//   ab    a glide from the track's sound (A) to the picked sound (B) in exactly `bars` steps, one per bar.
// Wander maps to the walk's temperature: 0 = always the closest neighbour; 1 = about as free as the spread of
// distances among a sound's nearest neighbours (median 0.08 cosine on this graph), i.e. nearly any of them.
import type { LoadedSong } from "../../data/song";
import type { Assignment } from "../../engine/revoicing/assignments";
import { glideNodes, pathAssignment } from "../../engine/revoicing/paths";
import { unitMap, type UnitMap } from "../../engine/revoicing/units";
import { WalkFeeder } from "../../engine/revoicing/walk-feed";
import type { TrackModeState } from "../../store/player";
import { navigation } from "./navigation";

const TEMPERATURE_MAX = .08;
const WALK_MEMORY = 16;
const AHEAD_UNITS = 32;

export interface LiveWalk { feeder: WalkFeeder; walk: Assignment & { kind: "walk" }; units: UnitMap }

/** Keep a walk's buffer ahead of the playhead (called a few times a second). */
export function feedWalk(w: LiveWalk, songTime: number): void { void w.feeder.ensure(w.walk, w.units.indexAt(songTime) + AHEAD_UNITS); }

export async function walkAssignment(mode: TrackModeState, start: number, song: LoadedSong, allowed: Uint8Array | null,
  now: number, seed: number): Promise<LiveWalk> {
  const nav = await navigation(), feeder = new WalkFeeder(nav, { batch: 32 });
  const units = unitMap({ kind: mode.step }, song.beatGrid);
  const walk = await feeder.open({ start, allowed, temperature: mode.wander * TEMPERATURE_MAX, memory: WALK_MEMORY, seed },
    units, Math.max(0, units.indexAt(now)));
  return { feeder, walk, units };
}

/** A to B; null when B is not picked or not reachable (the track keeps its sound). */
export async function glideAssignment(mode: TrackModeState, start: number, song: LoadedSong, allowed: Uint8Array | null,
  now: number): Promise<Assignment | null> {
  if (mode.target < 0 || start < 0) return null;
  const nav = await navigation(), units = unitMap({ kind: "bar" }, song.beatGrid);
  const nodes = await glideNodes(nav, start, mode.target, Math.max(1, mode.bars), { allowed });
  return nodes ? pathAssignment(nodes, units, Math.max(0, units.indexAt(now))) : null;
}

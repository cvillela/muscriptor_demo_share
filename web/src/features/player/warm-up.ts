// Switch a track's sound without a gap while the song plays: fetch the new assignment's samples for the track's next
// few seconds first (the prefetcher has already moved past them with the old sound), keep the old sound until the
// first ones are ready (at most WAIT_MS), then switch. Nothing to wait for when the song is stopped.
import type { AudioEngine } from "../../engine/audio/engine";
import { samplePitch } from "../../engine/audio/pitch-map";
import type { EngineNote, PointInfo } from "../../engine/audio/types";
import { pointAt, usesUnits, type Assignment } from "../../engine/revoicing/assignments";

const AHEAD_S = 4;
const FIRST = 6;
const WAIT_MS = 1500;
const POLICY = { outOfRange: "octave-fold", unknownRange: "assume-full" } as const;

/** The (point, pitch) samples `a` will play for `track` from `from` to `from + AHEAD_S`, in note order. */
export function upcoming(notes: readonly EngineNote[], track: number, a: Assignment, points: readonly PointInfo[], from: number): { point: number; pitch: number }[] {
  const out: { point: number; pitch: number }[] = [], seen = new Set<string>();
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    if (n.track !== track || n.start < from) continue;
    if (n.start >= from + AHEAD_S) break;
    const point = pointAt(a, usesUnits(a) ? a.units.indexAt(n.start) : 0, track, i), info = points[point];
    const pitch = info ? samplePitch(info, n.pitch, POLICY) : null;
    if (pitch === null || seen.has(`${point}:${pitch}`)) continue;
    seen.add(`${point}:${pitch}`); out.push({ point, pitch });
  }
  return out;
}

/** Prefetch `a`'s next samples for `track`, wait for the first ones (bounded), then call `apply`. */
export async function switchWhenReady(e: AudioEngine | null, notes: readonly EngineNote[], points: readonly PointInfo[],
  track: number, a: Assignment, apply: () => void): Promise<void> {
  if (!e || !e.isPlaying) { apply(); return; }
  const list = upcoming(notes, track, a, points, e.songTime());
  e.prefetch(list, 0);
  const first = Promise.all(list.slice(0, FIRST).map((r) => e.ready(r.point, r.pitch)));
  await Promise.race([first, new Promise((r) => setTimeout(r, WAIT_MS))]);
  apply();
}

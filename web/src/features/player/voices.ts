// Which sound plays each track before the visitor changes anything. Until the song markers exist (the
// library sound nearest each track's own state), a track starts on the most central sound of its instrument group on
// the primary map at layer 13 (drum pieces: of the drum sounds of the same GM note) that has playback samples.
// A stand-in, said in the UI.
import type { MapLabels } from "../../data/release-maps";
import type { Track } from "../../data/types/song";

/** The model's output group (0-35, 36 drums) -> the map's group index (0-34 melodic; 34 = singing voice). */
export const mapGroupOf = (t: Track): number | null => (t.is_drum || t.group_id === null ? null : Math.min(t.group_id, 34));

/** `members` sorted by distance to their centroid (positions float32 n*3): the most central sound first. */
export function byCentrality(members: number[], pos: Float32Array): number[] {
  if (!members.length) return [];
  const c = [0, 0, 0];
  for (const i of members) for (let k = 0; k < 3; k++) c[k]! += pos[3 * i + k]! / members.length;
  const d = (i: number) => (pos[3 * i]! - c[0]!) ** 2 + (pos[3 * i + 1]! - c[1]!) ** 2 + (pos[3 * i + 2]! - c[2]!) ** 2;
  return members.map((i) => [i, d(i)] as const).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
}

/** Index of the point nearest the centroid of `members`, or -1. */
export const medoid = (members: number[], pos: Float32Array): number => byCentrality(members, pos)[0] ?? -1;

/** Per track (index = track index), its candidate sounds, most central first. */
export function candidates(tracks: readonly Track[], labels: MapLabels, pos13: Float32Array): number[][] {
  const byGroup = new Map<number, number[]>(), byDrum = new Map<number, number[]>();
  for (let i = 0; i < labels.group.length; i++) {
    if (labels.drum[i]) (byDrum.get(labels.home_pitch[i]!) ?? byDrum.set(labels.home_pitch[i]!, []).get(labels.home_pitch[i]!)!).push(i);
    else (byGroup.get(labels.group[i]!) ?? byGroup.set(labels.group[i]!, []).get(labels.group[i]!)!).push(i);
  }
  const allDrums = [...byDrum.values()].flat(), allMelodic = [...byGroup.values()].flat();
  return tracks.map((t) => {
    if (t.is_drum) return byCentrality(byDrum.get(t.drum_note ?? -1) ?? allDrums, pos13);
    const g = mapGroupOf(t);
    return byCentrality((g !== null && byGroup.get(g)) || allMelodic, pos13);
  });
}

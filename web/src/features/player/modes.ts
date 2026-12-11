// A track's sound mode (the track panel) as a re-voicing assignment:
//   fixed   one sound (the dragged ring, or the track's starting sound);
//   random  a new random sound from the allowed groups on every bar (song's beat grid);
//   walk / ab  over the navigation graph (nav-modes.ts).
// Random pools keep only sounds whose playback samples exist (packs may still be missing).
import type { MapLabels } from "../../data/release-maps";
import type { LoadedSong } from "../../data/song";
import { maskOnly } from "../../engine/navigation/mask";
import { randomPool, type Assignment } from "../../engine/revoicing/assignments";
import { unitMap } from "../../engine/revoicing/units";
import { glideAssignment, walkAssignment, type LiveWalk } from "./nav-modes";

import type { TrackModeState } from "../../store/player";

export type TrackMode = TrackModeState;
export const DEFAULT_MODE: TrackMode = { kind: "fixed", groups: [], every: "bar", step: "bar", wander: .5, target: -1, bars: 8 };

const POOL = 16;
const PROBE_LIMIT = 120;

/** The points allowed by a group filter (empty = every shipped sound), without sounds whose pitch could not be verified
 *  (labels.pitch_ok = 0), so walks, trips and random draws never land on an out-of-tune sound. */
export function allowedMask(labels: MapLabels, groups: readonly number[]): Uint8Array {
  const want = groups.length ? new Set(groups) : null, ok = labels.pitch_ok, ids: number[] = [];
  labels.group.forEach((g, i) => { if ((!want || want.has(g)) && (ok?.[i] ?? 1) === 1) ids.push(i); });
  return maskOnly(labels.group.length, ids);
}

/** Up to POOL sounds from the mask that have samples, in a seeded random order. */
export async function availablePool(mask: Uint8Array, seed: number, hasSamples: (p: number) => Promise<boolean>): Promise<Int32Array> {
  const order = randomPool(mask, seed, PROBE_LIMIT), out: number[] = [];
  for (const p of order) {
    if (await hasSamples(p)) out.push(p);
    if (out.length >= POOL) break;
  }
  return Int32Array.from(out);
}

export interface ModeResult { assignment: Assignment; walk?: LiveWalk }

/** The assignment for a track's mode, starting at song time `now`; null keeps the current sound (A to B before B). */
export async function assignmentFor(mode: TrackMode, fixedPoint: number, song: LoadedSong, labels: MapLabels,
  channel: number, hasSamples: (p: number) => Promise<boolean>, now = 0): Promise<ModeResult | null> {
  const seed = (channel * 7919 + 17) >>> 0, allowed = allowedMask(labels, mode.groups);
  if (mode.kind === "fixed") return { assignment: { kind: "static", point: fixedPoint } };
  if (mode.kind === "walk") { const w = await walkAssignment(mode, fixedPoint, song, allowed, now, seed); return { assignment: w.walk, walk: w }; }
  if (mode.kind === "ab") { const a = await glideAssignment(mode, fixedPoint, song, allowed, now); return a && { assignment: a }; }
  const r = await randomAssignment(mode, fixedPoint, song, labels, seed, hasSamples);
  return { assignment: r };
}

async function randomAssignment(mode: TrackMode, fixedPoint: number, song: LoadedSong, labels: MapLabels, seed: number,
  hasSamples: (p: number) => Promise<boolean>): Promise<Assignment> {
  const mask = allowedMask(labels, mode.groups);
  const pool = await availablePool(mask, seed, hasSamples);
  if (!pool.length) return { kind: "static", point: fixedPoint };
  if (mode.every === "note") return { kind: "randomNote", mask, seed, poolSize: pool.length, pool };
  const units = unitMap({ kind: "bar" }, song.beatGrid), bars = Math.max(1, units.indexAt(song.song.duration_s) + 1);
  const nodes = new Int32Array(bars);
  for (let b = 0; b < bars; b++) nodes[b] = pool[(Math.imul(b + 1, 2654435761) >>> 0) % pool.length]!;
  return { kind: "path", nodes, units, startUnit: 0 };
}

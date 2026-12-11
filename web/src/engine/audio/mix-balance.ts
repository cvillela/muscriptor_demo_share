// Level the re-voiced tracks against each other and against the original recording, from the notes alone (no
// rendering). Every sample is first evened out to the same RMS (loudness.ts), so:
// - a track that plays N notes at once sums about sqrt(N) louder (uncorrelated notes): its gain is 1/sqrt(its average
//   number of sounding notes), so a strummed guitar does not bury a melody line;
// - the whole re-voiced mix then sits near target * sqrt(average number of active tracks): one more gain matches
//   that to the original recording's RMS, so the Original <-> MuScriptor slider crossfades between equal loudness.
import type { EngineNote } from "./types";

export interface BalanceOptions {
  /** Seconds a melodic note can sound at most (the rendered sample's length). */
  readonly melodicMaxS?: number;
  /** Seconds a drum hit counts for (its attack, where loudness.ts measures). */
  readonly drumS?: number;
  /** Per-note RMS that loudness.ts targets, linear. */
  readonly noteRms?: number;
}

/** Total length of the union of [start, end) intervals. */
export function unionLength(iv: [number, number][]): number {
  const s = iv.slice().sort((a, b) => a[0] - b[0]);
  if (!s.length) return 0;
  let total = 0, [a, b] = s[0]!;
  for (const [x, y] of s) {
    if (x > b) { total += b - a; a = x; b = y; } else b = Math.max(b, y);
  }
  return total + (b - a);
}

/** Per track: summed sounding time and the length of time it sounds at all. */
export function trackActivity(notes: readonly EngineNote[], isDrum: (track: number) => boolean, o: BalanceOptions = {}): Map<number, { sum: number; union: number }> {
  const iv = new Map<number, [number, number][]>();
  for (const n of notes) {
    const len = isDrum(n.track) ? (o.drumS ?? .5) : Math.min(Math.max(n.end - n.start, .1), o.melodicMaxS ?? 3);
    (iv.get(n.track) ?? iv.set(n.track, []).get(n.track)!).push([n.start, n.start + len]);
  }
  const out = new Map<number, { sum: number; union: number }>();
  for (const [t, list] of iv) out.set(t, { sum: list.reduce((acc, [x, y]) => acc + y - x, 0), union: unionLength(list) });
  return out;
}

/** Gain per track (index = track id) so tracks are level with each other and the mix matches `originalRms`. */
export function balanceGains(notes: readonly EngineNote[], isDrum: (track: number) => boolean, songLength: number,
  originalRms: number | null, o: BalanceOptions = {}): Map<number, number> {
  const act = trackActivity(notes, isDrum, o), noteRms = o.noteRms ?? 10 ** (-20 / 20);
  let activeTracks = 0;
  for (const a of act.values()) activeTracks += a.union / Math.max(songLength, 1e-6);
  const mixRms = noteRms * Math.sqrt(Math.max(activeTracks, 1e-3));
  const bus = originalRms && originalRms > 1e-5 ? Math.min(4, Math.max(.05, originalRms / mixRms)) : 1;
  const gains = new Map<number, number>();
  for (const [t, a] of act) gains.set(t, bus / Math.sqrt(Math.max(1, a.sum / Math.max(a.union, 1e-6))));
  return gains;
}

/** RMS of a decoded recording, from every `stride`-th sample of every channel. */
export function bufferRms(buf: { numberOfChannels: number; getChannelData(c: number): Float32Array }, stride = 8): number {
  let sum = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += stride) { sum += d[i]! * d[i]!; n++; }
  }
  return n ? Math.sqrt(sum / n) : 0;
}

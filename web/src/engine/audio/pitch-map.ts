// (point, note pitch, policy) -> the pitch of the sample to play, or null. Every semitone of a melodic
// point's range is rendered, so a note never gets pitch-shifted: it plays its own sample, an
// octave-equivalent one, or nothing. A drum point is one sample.
import { UNKNOWN_PITCH, type OutOfRange, type PointInfo, type UnknownRange } from "./types";

export interface PitchPolicy {
  readonly outOfRange: OutOfRange;
  readonly unknownRange: UnknownRange;
}

function known(pitch: number): boolean {
  return pitch !== UNKNOWN_PITCH;
}

/** Folds `pitch` by octaves into [low, high], or null when no octave of it lies in the range. */
export function foldIntoRange(pitch: number, low: number, high: number): number | null {
  if (low > high) return null;
  let p = pitch;
  if (p < low) p += 12 * Math.ceil((low - p) / 12);
  if (p > high) p -= 12 * Math.ceil((p - high) / 12);
  return p >= low && p <= high ? p : null;
}

export function samplePitch(point: PointInfo, pitch: number, policy: PitchPolicy): number | null {
  if (point.isDrum) return known(point.homePitch) ? point.homePitch : pitch;
  let low = point.rangeLow;
  let high = point.rangeHigh;
  if (!known(low) || !known(high)) {
    if (policy.unknownRange === "assume-full") return pitch;
    if (!known(point.homePitch)) return pitch;
    low = point.homePitch;
    high = point.homePitch;
  }
  if (pitch >= low && pitch <= high) return pitch;
  return policy.outOfRange === "octave-fold" ? foldIntoRange(pitch, low, high) : null;
}

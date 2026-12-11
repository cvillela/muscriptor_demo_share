// Even out the loudness of playback samples. The renders are peak-normalized per note (-3 dBFS), so a sustained pad
// sounds much louder than a plucked or struck note at the same peak, and a re-voiced song jumps in level from track
// to track. Each decoded note is scaled to a common RMS measured over its attack window, then capped so its peak
// stays below `peakMax`. Applied to samples only, never to the original recording.
import type { AudioPort, PortBuffer } from "./context";

export interface LoudnessOptions {
  /** RMS target, dBFS. */
  readonly targetDb?: number;
  /** Seconds from the note's start that are measured. */
  readonly windowS?: number;
  /** Highest peak after the gain (linear). */
  readonly peakMax?: number;
  /** Gain limits (linear), so near-silent or odd notes are not blown up. */
  readonly minGain?: number;
  readonly maxGain?: number;
}

interface ChannelData { getChannelData(c: number): Float32Array; numberOfChannels: number; sampleRate: number; length: number }

/** The gain that brings `buf` to the target (does not change it). */
export function loudnessGain(buf: ChannelData, o: LoudnessOptions = {}): number {
  const target = 10 ** ((o.targetDb ?? -20) / 20), n = Math.min(buf.length, Math.round((o.windowS ?? .5) * buf.sampleRate));
  let sum = 0, peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) sum += d[i]! * d[i]!;
    for (let i = 0; i < buf.length; i++) { const a = Math.abs(d[i]!); if (a > peak) peak = a; }
  }
  const rms = Math.sqrt(sum / Math.max(1, n * buf.numberOfChannels));
  if (rms <= 1e-6 || peak <= 1e-6) return 1;
  const g = Math.min(target / rms, (o.peakMax ?? .89) / peak);
  return Math.min(o.maxGain ?? 6, Math.max(o.minGain ?? .1, g));
}

/** Scale `buf` in place to the target loudness; returns it. */
export function normalizeLoudness<T extends ChannelData>(buf: T, o: LoudnessOptions = {}): T {
  const g = loudnessGain(buf, o);
  if (g === 1) return buf;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i]! *= g; }
  return buf;
}

/** A port whose decode() also evens out loudness (for the sample cache); every other member is the original port's. */
export function loudnessPort(port: AudioPort, o: LoudnessOptions = {}): AudioPort {
  return Object.create(port, {
    decode: { value: async (data: ArrayBuffer): Promise<PortBuffer> => normalizeLoudness(await port.decode(data) as unknown as ChannelData, o) as unknown as PortBuffer },
  }) as AudioPort;
}

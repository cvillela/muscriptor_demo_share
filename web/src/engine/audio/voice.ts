// Voices: one buffer source plus a per-voice gain envelope (attack de-click, release fade at note end),
// a polyphony cap per channel that steals the oldest voice, and fades for stop. Voice records are
// pooled; only the two Web Audio nodes are new per note (a buffer source is single-use by design).
import type { AudioPort, PortBuffer, PortBufferSource, PortGain, PortNode } from "./context";

export interface VoiceOptions {
  /** De-click ramp at note start, seconds. */
  readonly attack?: number;
  /** Fade after a melodic note's end (and before a buffer runs out), seconds. */
  readonly release?: number;
  /** Fade of a voice stolen by the polyphony cap or stopped by pause/seek, seconds. */
  readonly stopFade?: number;
  /** Voices per channel; the oldest is stolen beyond this. */
  readonly maxPerChannel?: number;
  /**
   * Priming correction (playback_format.md section 2), seconds. Positive: decoded samples start
   * with this much encoder delay, which is skipped. Negative: the decoder trimmed too much, so voices
   * start this much later.
   */
  readonly primingOffset?: number;
}

interface Voice {
  channel: number;
  source: PortBufferSource | null;
  gain: PortGain | null;
  start: number;
  attackEnd: number;
  releaseStart: number;
  releaseLevel: number;
  stopTime: number;
  stolen: boolean;
}

export class VoicePool {
  private readonly active: Voice[] = [];
  private readonly free: Voice[] = [];
  private readonly attack: number;
  private readonly release: number;
  private readonly stopFade: number;
  private readonly maxPerChannel: number;
  primingOffset: number;

  constructor(private readonly port: AudioPort, options: VoiceOptions = {}) {
    this.attack = options.attack ?? 0.002;
    this.release = options.release ?? 0.03;
    this.stopFade = options.stopFade ?? 0.01;
    this.maxPerChannel = options.maxPerChannel ?? 32;
    this.primingOffset = options.primingOffset ?? 0;
  }

  /** Voices not yet swept (playing, scheduled or fading). */
  get count(): number {
    return this.active.length;
  }

  /**
   * Plays `buffer` into `destination` at context time `when`. A melodic note (`end` given) fades out
   * at `end`; a drum hit (`end` null) plays its sample out.
   */
  start(channel: number, destination: PortNode, buffer: PortBuffer, when: number, end: number | null) {
    const skip = Math.max(0, this.primingOffset);
    const delay = Math.max(0, -this.primingOffset);
    const t0 = when + delay;
    const bufEnd = t0 + buffer.duration - skip;
    if (bufEnd <= t0) return;
    this.enforceCap(channel, t0);
    const attackEnd = Math.min(t0 + this.attack, bufEnd);
    const latest = Math.max(attackEnd, bufEnd - this.release);
    const releaseStart = end === null ? latest : Math.min(Math.max(end + delay, attackEnd), latest);
    const stopTime = Math.min(releaseStart + this.release, bufEnd);
    const v = this.free.pop() ?? emptyVoice();
    v.channel = channel;
    v.start = t0;
    v.attackEnd = attackEnd;
    v.releaseStart = releaseStart;
    v.releaseLevel = 1;
    v.stopTime = Math.max(stopTime, releaseStart);
    v.stolen = false;
    v.gain = this.port.createGain();
    v.source = this.port.createBufferSource();
    v.source.buffer = buffer;
    v.source.connect(v.gain);
    v.gain.connect(destination);
    const g = v.gain.gain;
    g.setValueAtTime(0, t0);
    g.linearRampToValueAtTime(1, attackEnd);
    g.setValueAtTime(1, releaseStart);
    g.linearRampToValueAtTime(0, v.stopTime);
    v.source.start(t0, skip);
    v.source.stop(v.stopTime);
    this.active.push(v);
  }

  /** Fades out every voice (or one channel's) from context time `now`. */
  stopAll(now: number, channel = -1): void {
    for (const v of this.active) {
      if (channel < 0 || v.channel === channel) this.fadeOut(v, now);
    }
  }

  /** Disconnects voices that have finished by context time `now` and recycles their records. */
  sweep(now: number): void {
    const list = this.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i]!;
      if (v.stopTime > now) continue;
      v.source?.disconnect();
      v.gain?.disconnect();
      v.source = null;
      v.gain = null;
      list[i] = list[list.length - 1]!;
      list.pop();
      this.free.push(v);
    }
  }

  private enforceCap(channel: number, when: number): void {
    let n = 0;
    let oldest: Voice | null = null;
    for (const v of this.active) {
      if (v.channel !== channel || v.stolen || v.stopTime <= when) continue;
      n++;
      if (oldest === null || v.start < oldest.start) oldest = v;
    }
    if (n >= this.maxPerChannel && oldest !== null) {
      this.fadeOut(oldest, when);
      oldest.stolen = true;
    }
  }

  /**
   * Fades a voice to silence from time `t`. A voice already releasing at `t` is left alone (it ends
   * within one release), because cancelling a running ramp would make the gain jump.
   */
  private fadeOut(v: Voice, t: number): void {
    if (t >= v.releaseStart || v.source === null || v.gain === null) return;
    const g = v.gain.gain;
    if (t <= v.start) {
      g.cancelScheduledValues(0);
      g.setValueAtTime(0, 0);
      v.source.stop(t);
      v.releaseStart = v.stopTime = t;
      return;
    }
    const level = envelopeAt(v, t);
    g.cancelScheduledValues(t);
    g.setValueAtTime(level, t);
    g.linearRampToValueAtTime(0, t + this.stopFade);
    v.source.stop(t + this.stopFade);
    v.releaseStart = t;
    v.releaseLevel = level;
    v.stopTime = t + this.stopFade;
  }
}

function emptyVoice(): Voice {
  return {
    channel: 0, source: null, gain: null, start: 0, attackEnd: 0, releaseStart: 0, releaseLevel: 1,
    stopTime: 0, stolen: false,
  };
}

/** The voice's gain at time `t`, from the envelope it was given. */
export function envelopeAt(v: Readonly<Voice>, t: number): number {
  if (t <= v.start || t >= v.stopTime) return 0;
  if (t < v.attackEnd) return (t - v.start) / (v.attackEnd - v.start);
  if (t < v.releaseStart) return 1;
  return v.releaseLevel * (1 - (t - v.releaseStart) / (v.stopTime - v.releaseStart));
}

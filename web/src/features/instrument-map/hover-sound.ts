// Hover-to-listen (exploration only): a sound's home-pitch note from its playback pack (packs/<point_id>), with a
// 12 ms fade-in and a 30 ms fade-out (no clicks when the next hover cuts it). MIDI playback has no such fades. The last
// CACHE decoded notes are kept, so moving back and forth over a region plays at once.
import { startAudio } from "../../engine/audio/context";
import { normalizeLoudness } from "../../engine/audio/loudness";
import { PACKS_BASE } from "../../data/base-url";
import type { MapBundle } from "../../data/map-bundle";
import { PackSampleSource } from "../../data/sampler-packs";

const FADE_IN = .012, FADE_OUT = .03, CACHE = 64;

export class HoverSound {
  enabled = false;
  private ctx: AudioContext | null = null;
  private source: PackSampleSource;
  private cache = new Map<number, AudioBuffer>();
  private cur: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private want = -1;

  constructor(private bundle: MapBundle) { this.source = new PackSampleSource(PACKS_BASE, bundle.pointIds); }

  /** Call from a click: browsers start audio only after a gesture. */
  async enable(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) { this.stop(); return; }
    const port = await startAudio();
    this.ctx ??= (await import("tone")).getContext().rawContext as AudioContext;
    void port;
  }

  private async buffer(point: number): Promise<AudioBuffer> {
    const hit = this.cache.get(point);
    if (hit) { this.cache.delete(point); this.cache.set(point, hit); return hit; }
    const bytes = await this.source.load(point, this.bundle.labels.home_pitch[point]!, new AbortController().signal);
    const buf = normalizeLoudness(await this.ctx!.decodeAudioData(bytes));
    this.cache.set(point, buf);
    if (this.cache.size > CACHE) this.cache.delete(this.cache.keys().next().value!);
    return buf;
  }

  stop(): void {
    if (!this.cur || !this.ctx) return;
    const { src, gain } = this.cur, t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    src.stop(t + FADE_OUT + .01);
    this.cur = null;
  }

  /** Play point i (-1 stops). A newer hover wins over a note still loading. */
  async play(point: number): Promise<void> {
    this.want = point;
    if (!this.enabled || point < 0 || !this.ctx) { this.stop(); return; }
    const buf = await this.buffer(point).catch(() => null);
    if (!buf || this.want !== point || !this.enabled) return;
    this.stop();
    const ctx = this.ctx, src = ctx.createBufferSource(), gain = ctx.createGain(), t = ctx.currentTime;
    src.buffer = buf; gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(.9, t + FADE_IN);
    src.connect(gain).connect(ctx.destination); src.start(t);
    this.cur = { src, gain };
  }
}

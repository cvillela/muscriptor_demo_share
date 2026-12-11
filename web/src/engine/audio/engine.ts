// The audio engine facade: wires transport, sampler cache, scheduler, voices, mixer and the original
// recording around one AudioPort. No React; consumers import this module directly (no barrel).
import { Transport } from "./clock";
import type { PortBuffer } from "./context";
import {
  clampLoop, engineStats, songShape, type AudioEngineInput, type AudioEngineOptions, type LoopRegion, type SampleRequest,
} from "./engine-options";
import { Mixer } from "./mixer";
import { OriginalPlayer } from "./original";
import { preroll } from "./preroll";
import { SamplerCache } from "./sampler-cache";
import { Scheduler } from "./scheduler";
import { intervalTicker } from "./ticker";
import type { EngineNote, EngineStats, TickSource } from "./types";
import { VoicePool } from "./voice";

export type { AudioEngineInput, AudioEngineOptions, LoopRegion, SampleRequest } from "./engine-options";

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class AudioEngine {
  readonly transport: Transport;
  readonly mixer: Mixer;
  readonly cache: SamplerCache;
  private readonly scheduler: Scheduler;
  private readonly voices: VoicePool;
  private readonly original: OriginalPlayer;
  private readonly ticker: TickSource;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly opts: AudioEngineOptions;
  private notesEnd = 0;
  /** The loop region as asked for; the clock gets it clamped (see clampLoop). */
  private loopAsked: LoopRegion | null = null;
  private request = 0;
  private wantPlaying = false;
  private ticking = false;
  private disposed = false;

  constructor(private readonly input: AudioEngineInput) {
    const { port, source, points, resolver } = input;
    this.opts = input.options ?? {};
    this.ticker = input.ticker ?? intervalTicker();
    this.wait = input.wait ?? defaultWait;
    this.transport = new Transport(port);
    this.mixer = new Mixer(port, this.opts);
    this.cache = new SamplerCache(source, (data) => port.decode(data), this.opts);
    this.voices = new VoicePool(port, this.opts);
    this.original = new OriginalPlayer(port, this.mixer.originalBus);
    const policy = {
      outOfRange: this.opts.outOfRange ?? "octave-fold",
      unknownRange: this.opts.unknownRange ?? "assume-full",
    } as const;
    const deps = { port, transport: this.transport, mixer: this.mixer, voices: this.voices };
    this.scheduler = new Scheduler({ ...deps, cache: this.cache, resolver, points, policy }, this.opts);
  }

  get isPlaying(): boolean {
    return this.transport.isPlaying;
  }
  /** Song length: the last note's end or the recording's end, whichever is later. */
  get duration(): number {
    return Math.max(this.notesEnd, this.original.buffer?.duration ?? 0);
  }
  songTime(): number {
    return this.transport.songTime();
  }
  /** What the listener hears now (output latency compensated). Visuals read this every frame. */
  songTimeForDisplay(): number {
    return this.transport.songTimeForDisplay();
  }

  /** Loads a song: one channel per track (channel id = track index), position 0, no loop. */
  setSong(notes: readonly EngineNote[]): void {
    this.pause();
    this.scheduler.setNotes(notes);
    for (const id of this.mixer.channelIds()) this.mixer.removeChannel(id);
    const { tracks, end } = songShape(notes);
    for (const t of tracks) this.mixer.addChannel(t, t);
    this.notesEnd = end;
    this.loopAsked = null;
    this.transport.setLoop(null, 0);
    this.transport.seek(0, 0);
  }

  /** Sets (or removes) the original recording; while playing, it joins in sync at once. */
  setOriginal(buffer: PortBuffer | null): void {
    const now = this.input.port.currentTime;
    this.original.buffer = buffer;
    if (buffer === null) this.original.stop(now);
    const loop = clampLoop(this.loopAsked, this.loopLimit());
    const t = this.transport;
    if (t.loop?.start !== loop?.start || t.loop?.end !== loop?.end) this.applyLoop(loop);
    else if (buffer !== null && t.isPlaying) {
      const at = now + (this.opts.startDelay ?? 0.05);
      this.original.start(at, t.songTimeAt(at), t.loop);
    }
  }
  async decodeOriginal(data: ArrayBuffer): Promise<void> {
    this.setOriginal(await this.input.port.decode(data));
  }

  /** Prefetches the first window, then starts the clock (after at most prerollTimeoutMs). */
  async play(): Promise<void> {
    if (this.transport.isPlaying || this.disposed) return;
    this.wantPlaying = true;
    await this.startAfterPreroll(++this.request);
  }

  pause(): void {
    this.request++;
    this.wantPlaying = false;
    this.halt();
  }

  /** Moves the playhead; while playing, prefetches around the target and resumes there. */
  async seek(songTime: number): Promise<void> {
    const req = ++this.request;
    this.halt();
    this.transport.seek(songTime, 0);
    if (this.wantPlaying) await this.startAfterPreroll(req);
  }

  /**
   * Sets or clears the loop, clamped to the recording (or song) length so the clock and the recording
   * wrap together. While playing it takes effect after what is already scheduled: no gap, no jump.
   * Throws a RangeError if nothing of the region lies within the song.
   */
  setLoop(region: LoopRegion | null): void {
    const loop = clampLoop(region, this.loopLimit());
    if (region !== null && loop === null) throw new RangeError("loop region is outside the song");
    this.loopAsked = region;
    this.applyLoop(loop);
  }

  setGain(channel: number, gain: number): void {
    this.mixer.setGain(channel, gain);
  }
  setMute(channel: number, muted: boolean): void {
    this.mixer.setMute(channel, muted);
  }
  setSolo(channel: number, soloed: boolean): void {
    this.mixer.setSolo(channel, soloed);
  }
  /** 0 = original recording only, 1 = re-voiced only (equal-power crossfade). */
  setBlend(blend: number): void {
    this.mixer.setBlend(blend);
  }

  /** A new channel over `track`'s notes; the resolver is asked for points under `channel`. */
  addChannel(channel: number, track: number): void {
    this.mixer.addChannel(channel, track);
  }
  removeChannel(channel: number): void {
    this.voices.stopAll(this.input.port.currentTime, channel);
    this.mixer.removeChannel(channel);
    this.ensureTicking();
  }

  /** Resolves once (point, pitch) is cached, failed or cancelled (to switch sounds without a gap). */
  ready(point: number, pitch: number): Promise<void> { return this.cache.ready(point, pitch); }
  /** Queues samples; `due` orders them against the scheduler's own requests (context seconds). */
  prefetch(list: readonly SampleRequest[], due = Infinity): void {
    for (const r of list) this.cache.prefetch(r.point, r.pitch, due);
  }

  setPrimingOffset(seconds: number): void {
    this.voices.primingOffset = seconds;
  }

  stats(): EngineStats {
    return engineStats(this.cache.stats, this.scheduler, this.voices.count);
  }

  dispose(): void {
    this.pause();
    this.disposed = true;
    this.cache.clear();
    this.mixer.dispose();
    this.ticking = false;
    this.ticker.stop();
    this.ticker.dispose?.();
  }

  private loopLimit(): number {
    return this.original.buffer?.duration ?? this.notesEnd;
  }

  private applyLoop(loop: LoopRegion | null): void {
    const t = this.transport;
    if (!t.isPlaying) return t.setLoop(loop, 0);
    const at = Math.max(this.scheduler.scheduledUntil, this.input.port.currentTime);
    t.setLoop(loop, at);
    this.original.start(at, t.songTimeAt(at), loop);
  }

  private async startAfterPreroll(req: number): Promise<void> {
    const o = this.opts;
    const from = this.transport.songTime();
    await preroll(this.scheduler, this.cache, from, o.prerollWindow ?? 2, o.prerollTimeoutMs ?? 1500, this.wait);
    if (req !== this.request || this.disposed || this.transport.isPlaying) return;
    const at = this.input.port.currentTime + (o.startDelay ?? 0.05);
    this.transport.play(at);
    this.original.start(at, this.transport.songTimeAt(at), this.transport.loop);
    this.ensureTicking();
    this.tick();
  }

  /** Stops sound and the clock, keeping `wantPlaying`. The ticker runs on to clean up the fades. */
  private halt(): void {
    if (!this.transport.isPlaying) return;
    const now = this.input.port.currentTime;
    this.transport.pause();
    this.voices.stopAll(now);
    this.original.stop(now);
  }

  private ensureTicking(): void {
    if (this.ticking || this.disposed) return;
    this.ticking = true;
    this.ticker.start(this.tick, this.opts.tickMs ?? 25);
  }

  /** Schedules while playing; always sweeps finished nodes, and stops itself once idle and paused. */
  private readonly tick = () => {
    const now = this.input.port.currentTime;
    const playing = this.transport.isPlaying;
    if (playing) this.scheduler.tick();
    this.voices.sweep(now);
    this.mixer.sweep(now);
    this.original.sweep(now);
    if (playing && !this.transport.isLooping && this.transport.songTime() >= this.duration) {
      this.finish();
    } else if (!playing && this.voices.count + this.mixer.pendingRemovals + this.original.retiring === 0) {
      this.ticking = false;
      this.ticker.stop();
    }
  };

  /** The song ran out: stop the clock but let the last notes ring out (the ticker sweeps them). */
  private finish(): void {
    this.request++;
    this.wantPlaying = false;
    this.transport.pause();
    this.input.onEnded?.();
  }
}

export function createAudioEngine(input: AudioEngineInput): AudioEngine {
  return new AudioEngine(input);
}

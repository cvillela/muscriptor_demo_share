// Mixer: pure gain logic (DAW mute/solo, equal-power blend) plus thin node wiring.
//   channel gains -> re-voiced bus --\
//                    original bus ----> master -> destination
// Channels are keyed by id; each plays one source track's notes (a duplicate is a second channel over
// the same track, with its own resolver key; the re-voicing engine owns that model).
import type { AudioPort, PortGain, PortNode } from "./context";

export interface ChannelState {
  readonly id: number;
  readonly track: number;
  gain: number;
  muted: boolean;
  soloed: boolean;
}

/** DAW semantics: mute always wins; if anything is soloed, only soloed channels sound. */
export function effectiveGain(ch: ChannelState, anySolo: boolean): number {
  if (ch.muted) return 0;
  if (anySolo && !ch.soloed) return 0;
  return ch.gain;
}

/** Equal-power crossfade: blend 0 = original only, 1 = re-voiced only; power sums to 1. */
export function originalGain(blend: number): number {
  return Math.cos(clamp01(blend) * Math.PI * 0.5);
}
export function revoicedGain(blend: number): number {
  return Math.sin(clamp01(blend) * Math.PI * 0.5);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export interface MixerOptions {
  /** Initial original <-> re-voiced blend. */
  readonly blend?: number;
  /** Gain changes reach ~95% of their target in this many seconds (no zipper noise). */
  readonly rampTime?: number;
}

interface Channel extends ChannelState {
  readonly node: PortGain;
}

const NO_CHANNELS: readonly ChannelState[] = [];

export class Mixer {
  readonly master: PortGain;
  readonly revoicedBus: PortGain;
  readonly originalBus: PortGain;
  private readonly channels = new Map<number, Channel>();
  private byTrack = new Map<number, ChannelState[]>();
  private readonly retiring: { node: PortGain; at: number }[] = [];
  private blend: number;
  private soloActive = false;
  private readonly tau: number;

  constructor(private readonly port: AudioPort, options: MixerOptions = {}) {
    this.tau = (options.rampTime ?? 0.01) / 3;
    this.blend = clamp01(options.blend ?? 0.5);
    this.master = port.createGain();
    this.revoicedBus = port.createGain();
    this.originalBus = port.createGain();
    this.revoicedBus.connect(this.master);
    this.originalBus.connect(this.master);
    this.master.connect(port.destination);
    this.revoicedBus.gain.value = revoicedGain(this.blend);
    this.originalBus.gain.value = originalGain(this.blend);
  }

  addChannel(id: number, track: number): void {
    if (this.channels.has(id)) throw new Error(`channel ${id} exists`);
    const node = this.port.createGain();
    node.connect(this.revoicedBus);
    const ch: Channel = { id, track, gain: 1, muted: false, soloed: false, node };
    this.channels.set(id, ch);
    this.reindex();
    node.gain.value = effectiveGain(ch, this.anySolo());
    this.applyGains();
  }

  /** Fades the channel out and disconnects it once the fade is done (see `sweep`). */
  removeChannel(id: number): void {
    const ch = this.channels.get(id);
    if (ch === undefined) return;
    this.channels.delete(id);
    this.reindex();
    this.ramp(ch.node, 0);
    this.retiring.push({ node: ch.node, at: this.port.currentTime + this.tau * 6 });
    this.applyGains();
  }

  has(id: number): boolean {
    return this.channels.has(id);
  }
  channelIds(): number[] {
    return [...this.channels.keys()];
  }
  /** Channels playing `track`'s notes (stable array until the next add/remove). */
  channelsFor(track: number): readonly ChannelState[] {
    return this.byTrack.get(track) ?? NO_CHANNELS;
  }
  input(id: number): PortNode | null {
    return this.channels.get(id)?.node ?? null;
  }
  isAudible(id: number): boolean {
    const ch = this.channels.get(id);
    return ch !== undefined && effectiveGain(ch, this.soloActive) > 0;
  }

  setGain(id: number, gain: number): void {
    this.update(id, (ch) => (ch.gain = Math.max(0, gain)));
  }
  setMute(id: number, muted: boolean): void {
    this.update(id, (ch) => (ch.muted = muted));
  }
  setSolo(id: number, soloed: boolean): void {
    this.update(id, (ch) => (ch.soloed = soloed));
  }
  setBlend(blend: number): void {
    this.blend = clamp01(blend);
    this.ramp(this.revoicedBus, revoicedGain(this.blend));
    this.ramp(this.originalBus, originalGain(this.blend));
  }
  getBlend(): number {
    return this.blend;
  }

  /** Removed channels still fading out, waiting for `sweep`. */
  get pendingRemovals(): number {
    return this.retiring.length;
  }

  /** Disconnects removed channels whose fade has finished. */
  sweep(now: number): void {
    for (let i = this.retiring.length - 1; i >= 0; i--) {
      if (this.retiring[i]!.at > now) continue;
      this.retiring[i]!.node.disconnect();
      this.retiring.splice(i, 1);
    }
  }

  dispose(): void {
    for (const ch of this.channels.values()) ch.node.disconnect();
    for (const r of this.retiring) r.node.disconnect();
    this.channels.clear();
    this.retiring.length = 0;
    this.master.disconnect();
  }

  private update(id: number, change: (ch: Channel) => void): void {
    const ch = this.channels.get(id);
    if (ch === undefined) return;
    change(ch);
    this.applyGains();
  }

  /** Solo changes affect every channel, so all targets are re-derived together. */
  private applyGains(): void {
    this.soloActive = this.anySolo();
    for (const ch of this.channels.values()) this.ramp(ch.node, effectiveGain(ch, this.soloActive));
  }

  private anySolo(): boolean {
    for (const ch of this.channels.values()) if (ch.soloed) return true;
    return false;
  }

  private ramp(node: PortGain, target: number): void {
    const now = this.port.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setTargetAtTime(target, now, this.tau);
  }

  private reindex(): void {
    const next = new Map<number, ChannelState[]>();
    for (const ch of this.channels.values()) {
      const list = next.get(ch.track);
      if (list === undefined) next.set(ch.track, [ch]);
      else list.push(ch);
    }
    this.byTrack = next;
  }
}

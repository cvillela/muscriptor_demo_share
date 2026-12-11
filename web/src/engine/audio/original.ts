// The original recording: one decoded buffer started on the transport's anchor (song time s sounds at
// context time anchor + s - songT0, like every note), so it stays sample-locked to the notes. Loops use
// the buffer source's own sample-accurate loop points; restarts crossfade (identical, in-phase signal,
// so a linear crossfade keeps the level constant).
import type { AudioPort, PortBuffer, PortBufferSource, PortGain, PortNode } from "./context";

interface Playback {
  readonly source: PortBufferSource;
  readonly gain: PortGain;
  readonly stopAt: number;
}

export class OriginalPlayer {
  buffer: PortBuffer | null = null;
  private current: Playback | null = null;
  private readonly old: Playback[] = [];

  constructor(
    private readonly port: AudioPort,
    private readonly destination: PortNode,
    private readonly fade = 0.01,
  ) {}

  get isPlaying(): boolean {
    return this.current !== null;
  }
  /** Faded-out playbacks still waiting for `sweep`. */
  get retiring(): number {
    return this.old.length;
  }

  /**
   * Plays from `songTime` at context time `at`, looping over `loop` if the playhead is before its
   * end. Any playback already running crossfades out at `at`.
   */
  start(at: number, songTime: number, loop: { start: number; end: number } | null): void {
    this.retire(at, true);
    const buffer = this.buffer;
    if (buffer === null || songTime >= buffer.duration) return;
    const source = this.port.createBufferSource();
    const gain = this.port.createGain();
    source.buffer = buffer;
    if (loop !== null && songTime < loop.end) {
      source.loop = true;
      source.loopStart = loop.start;
      // The engine clamps the loop region to the recording, so this wraps exactly where the clock does.
      source.loopEnd = loop.end;
    }
    source.connect(gain);
    gain.connect(this.destination);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + this.fade);
    source.start(at, songTime);
    this.current = { source, gain, stopAt: Infinity };
  }

  /** Fades out from context time `now` (pause, seek, song change). */
  stop(now: number): void {
    this.retire(now, false);
  }

  /** Disconnects playbacks whose fade-out is over. */
  sweep(now: number): void {
    for (let i = this.old.length - 1; i >= 0; i--) {
      const p = this.old[i]!;
      if (p.stopAt > now) continue;
      p.source.disconnect();
      p.gain.disconnect();
      this.old.splice(i, 1);
    }
  }

  private retire(at: number, crossfade: boolean): void {
    const p = this.current;
    if (p === null) return;
    this.current = null;
    const g = p.gain.gain;
    g.cancelScheduledValues(at);
    if (crossfade) {
      g.setValueAtTime(1, at);
      g.linearRampToValueAtTime(0, at + this.fade);
    } else {
      g.setTargetAtTime(0, at, this.fade / 3);
    }
    const stopAt = at + this.fade * (crossfade ? 1 : 3);
    p.source.stop(stopAt);
    this.old.push({ source: p.source, gain: p.gain, stopAt });
  }
}

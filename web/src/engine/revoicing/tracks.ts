// The track/duplicate model. Every transcribed track has an original channel (channel id = track index,
// added by the audio engine's AudioEngine.setSong). A duplicate is a new channel id over the same track's notes
// with its own assignment; this module adds and removes those channels on the audio side. Duplicate ids
// are never reused, so a late event for a removed channel cannot reach a new one.
// One assignment object may serve several channels (e.g. a duplicate sharing its source's walk): it is
// counted, and `onRelease` runs only when the last channel lets go of it.
import type { PointInfo } from "../audio/types";
import type { Assignment } from "./assignments";
import { incompatiblePoint, type Compatibility } from "./compatibility";
import type { RevoicingResolver } from "./resolver";

const NO_CHANNELS: readonly number[] = [];

export interface TrackInfo {
  readonly track: number;
  readonly isDrum: boolean;
}

/** The slice of the audio engine's AudioEngine (or Mixer) that this model drives. */
export interface ChannelSink {
  addChannel(channel: number, track: number): void;
  removeChannel(channel: number): void;
}

export interface TrackModelInput {
  readonly sink: ChannelSink;
  readonly resolver: RevoicingResolver;
  readonly points: readonly PointInfo[];
  readonly tracks: readonly TrackInfo[];
  /** Initial assignment of every original channel. */
  readonly initial: (track: TrackInfo) => Assignment;
  /** Whether a drum track may take a melodic point and vice versa. */
  readonly compatibility: Compatibility;
  /** Called once no channel uses an assignment any more (e.g. to close its walk session). */
  readonly onRelease?: (assignment: Assignment) => void;
}

export class TrackModel {
  private readonly info = new Map<number, TrackInfo>();
  /** Channel ids per track, original first; arrays are replaced (never mutated) on change. */
  private readonly byTrack = new Map<number, readonly number[]>();
  private readonly trackOf = new Map<number, number>();
  private readonly uses = new Map<Assignment, number>();
  private nextId: number;

  constructor(private readonly input: TrackModelInput) {
    let maxTrack = -1;
    for (const t of input.tracks) {
      if (this.info.has(t.track)) throw new Error(`track ${t.track} listed twice`);
      this.info.set(t.track, t);
      this.byTrack.set(t.track, [t.track]);
      this.trackOf.set(t.track, t.track);
      this.setAssignment(t.track, input.initial(t));
      maxTrack = Math.max(maxTrack, t.track);
    }
    this.nextId = maxTrack + 1;
  }

  /** Channel ids playing `track`'s notes (stable array until the next duplicate or remove). */
  channelsFor(track: number): readonly number[] {
    return this.byTrack.get(track) ?? NO_CHANNELS;
  }

  trackOfChannel(channel: number): number | undefined {
    return this.trackOf.get(channel);
  }

  isDuplicate(channel: number): boolean {
    const track = this.trackOf.get(channel);
    return track !== undefined && track !== channel;
  }

  /** Every channel id, ascending. */
  channels(): number[] {
    return [...this.trackOf.keys()].sort((a, b) => a - b);
  }

  /** A new channel over the same notes as `fromChannel`, with its own assignment; returns its id. */
  duplicate(fromChannel: number, assignment: Assignment): number {
    const track = this.requireTrack(fromChannel);
    this.check(track, assignment);
    const id = this.nextId++;
    this.input.sink.addChannel(id, track); // first: if it throws, the model is unchanged
    this.trackOf.set(id, track);
    this.byTrack.set(track, [...this.channelsFor(track), id]);
    this.bind(id, assignment);
    return id;
  }

  /** Removes a duplicate (original channels stay; mute them instead). */
  remove(channel: number): void {
    const track = this.requireTrack(channel);
    if (track === channel) throw new Error(`channel ${channel} is an original track; only duplicates are removed`);
    this.input.sink.removeChannel(channel);
    this.trackOf.delete(channel);
    this.byTrack.set(track, this.channelsFor(track).filter((c) => c !== channel));
    this.unbind(channel);
  }

  /** Sets a channel's assignment; every point it holds must suit the track. */
  setAssignment(channel: number, assignment: Assignment): void {
    this.check(this.requireTrack(channel), assignment);
    if (this.input.resolver.get(channel) === assignment) return;
    this.unbind(channel);
    this.bind(channel, assignment);
  }

  assignment(channel: number): Assignment | undefined {
    return this.input.resolver.get(channel);
  }

  /** How many channels use `assignment`. */
  usesOf(assignment: Assignment): number {
    return this.uses.get(assignment) ?? 0;
  }

  /**
   * Tears the model down (before a song change): removes the duplicate channels, releases every
   * assignment once (closing walk sessions) and forgets every channel. Original channels are left to
   * the audio engine's setSong, which removes them.
   */
  dispose(): void {
    for (const [channel, track] of this.trackOf) if (channel !== track) this.input.sink.removeChannel(channel);
    for (const channel of this.trackOf.keys()) this.input.resolver.delete(channel);
    const released = [...this.uses.keys()];
    this.uses.clear();
    this.trackOf.clear();
    this.byTrack.clear();
    this.info.clear();
    for (const a of released) this.input.onRelease?.(a);
  }

  private bind(channel: number, assignment: Assignment): void {
    this.input.resolver.set(channel, assignment);
    this.uses.set(assignment, this.usesOf(assignment) + 1);
  }

  private unbind(channel: number): void {
    const old = this.input.resolver.get(channel);
    this.input.resolver.delete(channel);
    if (old === undefined) return;
    const left = this.usesOf(old) - 1;
    if (left > 0) {
      this.uses.set(old, left);
      return;
    }
    this.uses.delete(old);
    this.input.onRelease?.(old);
  }

  private requireTrack(channel: number): number {
    const track = this.trackOf.get(channel);
    if (track === undefined) throw new Error(`no channel ${channel}`);
    return track;
  }

  private check(track: number, a: Assignment): void {
    const isDrum = this.info.get(track)!.isDrum;
    const bad = incompatiblePoint(this.input.points, isDrum, a, this.input.compatibility);
    if (bad >= 0) throw new Error(`point ${bad} is not allowed on ${isDrum ? "drum" : "melodic"} track ${track}`);
  }
}

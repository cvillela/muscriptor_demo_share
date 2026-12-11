// Song -> the audio engine's EngineNote[] (sorted by start), the track table and the beat grid.
import type { EngineNote } from "../engine/audio/types";
import { type FetchOptions, fetchJson } from "./fetch";
import { validateSong } from "./song-check";
import type { Song, Track } from "./types/song";

export interface BeatGrid {
  /** Beat times, seconds, as song.json lists them; empty when it has none. */
  readonly beats: readonly number[];
  /** Downbeat times, seconds; empty when song.json has none. */
  readonly downbeats: readonly number[];
}

export interface LoadedSong {
  readonly song: Song;
  /** Every note, sorted by start; `track` indexes `tracks`. */
  readonly notes: readonly EngineNote[];
  readonly tracks: readonly Track[];
  /** null when the song has neither beats nor downbeats. */
  readonly beatGrid: BeatGrid | null;
}

/** The notes as the audio engine's EngineNote, sorted by start (the contract already sorts them; validateSong checks). */
export function engineNotes(song: Song): EngineNote[] {
  const { start, end, pitch, track } = song.notes;
  const notes = new Array<EngineNote>(start.length);
  for (let i = 0; i < start.length; i++) {
    notes[i] = { start: start[i] as number, end: end[i] as number, pitch: pitch[i] as number, track: track[i] as number };
  }
  return notes;
}

export function beatGrid(song: Song): BeatGrid | null {
  if (song.beats === null && song.downbeats === null) return null;
  return { beats: song.beats ?? [], downbeats: song.downbeats ?? [] };
}

/** Validates a parsed song.json and adapts it for the engine. Pure: no I/O. */
export function decodeSong(json: unknown): LoadedSong {
  const song = validateSong(json);
  return { song, notes: engineNotes(song), tracks: song.tracks, beatGrid: beatGrid(song) };
}

export async function loadSong(url: string, opts: FetchOptions = {}): Promise<LoadedSong> {
  return decodeSong(await fetchJson(url, opts));
}

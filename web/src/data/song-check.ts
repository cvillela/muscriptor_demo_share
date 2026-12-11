// song.json: the JSON Schema check plus the model rules the schema cannot express.
import { ContractError } from "./contract-error";
import { checkSchema } from "./schema-check";
import type { LoopChunk, NoteColumns, Song, Track } from "./types/song";
import { songSchema } from "./types/song.schema";

const DRUM_GROUP = 36;
const TOLERANCE = 1e-6;

function fail(message: string): ContractError {
  return new ContractError(`song.json: ${message}`);
}

function checkTrack(t: Track): void {
  if (t.is_drum !== (t.group_id === DRUM_GROUP)) throw fail(`track ${t.id}: is_drum must be true exactly when group_id is 36`);
  if (t.is_drum && (t.drum_note === null || t.program !== null)) throw fail(`track ${t.id}: a drum track has drum_note and no program`);
  if (!t.is_drum && (t.program === null || t.drum_note !== null)) {
    throw fail(`track ${t.id}: a melodic track has program and no drum_note`);
  }
  const expected = t.is_drum ? `d${t.drum_note}` : `p${t.program}`;
  if (t.id !== expected) throw fail(`track id must be "${expected}", got "${t.id}"`);
  if (t.pitch_min > t.pitch_max) throw fail(`track ${t.id}: pitch_min > pitch_max`);
  if (t.is_drum && (t.pitch_min !== t.drum_note || t.pitch_max !== t.drum_note)) {
    throw fail(`track ${t.id}: a drum track's pitch range is its drum note`);
  }
}

function checkNotes(notes: NoteColumns): void {
  const n = notes.start.length;
  if (notes.end.length !== n || notes.pitch.length !== n || notes.track.length !== n) {
    throw fail("notes: start, end, pitch and track must have the same length");
  }
  for (let i = 0; i < n; i++) {
    const start = notes.start[i] as number;
    if ((notes.end[i] as number) < start) throw fail(`note ${i} ends before it starts`);
    if (i > 0 && start < (notes.start[i - 1] as number)) throw fail(`notes must be sorted by start (note ${i})`);
  }
}

function checkTrackNotes(song: Song): void {
  const { tracks, notes } = song;
  if (new Set(tracks.map((t) => t.id)).size !== tracks.length) throw fail("track ids must be unique");
  const count = new Array<number>(tracks.length).fill(0);
  const low = new Array<number>(tracks.length).fill(Infinity);
  const high = new Array<number>(tracks.length).fill(-Infinity);
  for (let i = 0; i < notes.track.length; i++) {
    const t = notes.track[i] as number;
    if (t >= tracks.length) throw fail(`note ${i}: track index ${t} out of range`);
    const p = notes.pitch[i] as number;
    count[t] = (count[t] as number) + 1;
    low[t] = Math.min(low[t] as number, p);
    high[t] = Math.max(high[t] as number, p);
  }
  tracks.forEach((track, i) => {
    if (count[i] !== track.n_notes) throw fail(`track ${track.id}: n_notes ${track.n_notes} != ${count[i]} notes`);
    if (low[i] !== track.pitch_min || high[i] !== track.pitch_max) {
      throw fail(`track ${track.id}: pitch range does not match its notes`);
    }
  });
}

function checkLoops(loops: LoopChunk[], chunkS: number, durationS: number): void {
  loops.forEach((loop, i) => {
    if (i > 0 && loop.chunk <= (loops[i - 1] as LoopChunk).chunk) {
      throw fail("loops must be sorted by chunk, one entry per chunk");
    }
    if (Math.abs(loop.start_s - loop.chunk * chunkS) > TOLERANCE) {
      throw fail(`loop chunk ${loop.chunk}: start_s must be chunk * chunk_s`);
    }
    const limit = Math.min((loop.chunk + 1) * chunkS, durationS);
    if (!(loop.start_s < loop.end_s && loop.end_s <= limit + TOLERANCE)) {
      throw fail(`loop chunk ${loop.chunk}: end_s must lie in (start_s, ${limit}]`);
    }
  });
}

/** Validates a parsed song.json. */
export function validateSong(json: unknown): Song {
  const song = checkSchema<Song>(json, songSchema, "song.json");
  song.tracks.forEach(checkTrack);
  checkNotes(song.notes);
  checkTrackNotes(song);
  if (song.audio.url.split("/")[1] !== song.id) throw fail("audio.url must be songs/<song id>/audio.<ext>");
  checkLoops(song.loops, song.chunk_s, song.duration_s);
  return song;
}

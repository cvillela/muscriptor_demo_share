import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { BASE, fakeServer, fixtureJson } from "./fixture-server";
import { decodeSong, loadSong } from "./song";

type Json = Record<string, unknown>;

function song(): Json {
  return structuredClone(fixtureJson("song.json")) as Json;
}

function notes(s: Json): Record<"start" | "end" | "pitch" | "track", number[]> {
  return s.notes as Record<"start" | "end" | "pitch" | "track", number[]>;
}

function errorOf(s: Json): string {
  try {
    decodeSong(s);
  } catch (err) {
    expect(err).toBeInstanceOf(ContractError);
    return (err as Error).message;
  }
  throw new Error("expected a ContractError");
}

describe("decodeSong", () => {
  it("turns the note columns into EngineNotes sorted by start", () => {
    const s = song();
    const loaded = decodeSong(s);
    const cols = notes(s);
    expect(loaded.notes.length).toBe(cols.start.length);
    expect(loaded.notes[1]).toEqual({ start: cols.start[1], end: cols.end[1], pitch: cols.pitch[1], track: cols.track[1] });
    for (let i = 1; i < loaded.notes.length; i++) {
      expect(loaded.notes[i]!.start).toBeGreaterThanOrEqual(loaded.notes[i - 1]!.start);
    }
    expect(loaded.tracks.map((t) => t.id)).toEqual(["p0", "p33", "d36"]);
  });

  it("returns the beat grid, or null without one", () => {
    expect(decodeSong(song()).beatGrid?.downbeats).toEqual([0, 2, 4, 6, 8]);
    expect(decodeSong({ ...song(), beats: null, downbeats: null }).beatGrid).toBeNull();
  });

  it("accepts a track outside the model's group table (group_id null)", () => {
    const s = song();
    const track = (s.tracks as Json[])[1] as Json;
    Object.assign(track, { id: "p97", group_id: null, group_name: "program_97", program: 97 });
    expect(decodeSong(s).tracks[1]?.group_id).toBeNull();
  });
});

describe("decodeSong rejects bad inputs", () => {
  it("unknown keys and wrong types", () => {
    expect(errorOf({ ...song(), tempo: 120 })).toBe('song.json: (top level): unknown key "tempo"');
    const s = song();
    notes(s).pitch[0] = 128;
    expect(errorOf(s)).toBe("song.json: .notes.pitch[0]: must be <= 127, got 128");
  });

  it("note columns of different lengths, unsorted notes, notes ending early", () => {
    const a = song();
    notes(a).end.pop();
    expect(errorOf(a)).toContain("must have the same length");
    const b = song();
    notes(b).start[0] = 9.9;
    expect(errorOf(b)).toMatch(/sorted by start|ends before it starts/);
    const c = song();
    notes(c).end[0] = -1;
    expect(errorOf(c)).toContain("note 0 ends before it starts");
  });

  it("tracks that disagree with their notes or their kind", () => {
    const a = song();
    ((a.tracks as Json[])[0] as Json).n_notes = 99;
    expect(errorOf(a)).toContain("track p0: n_notes 99");
    const b = song();
    ((b.tracks as Json[])[0] as Json).id = "p1";
    expect(errorOf(b)).toContain('track id must be "p0"');
    const c = song();
    notes(c).track[0] = 7;
    expect(errorOf(c)).toContain("track index 7 out of range");
    const d = song();
    ((d.tracks as Json[])[2] as Json).is_drum = false;
    expect(errorOf(d)).toContain("is_drum must be true exactly when group_id is 36");
  });

  it("loops out of order or outside their chunk", () => {
    const s = song();
    (s.loops as Json[])[0]!.end_s = 11;
    expect(errorOf(s)).toContain("loop chunk 1: end_s must lie in");
  });
});

describe("loadSong", () => {
  it("fetches and decodes song.json", async () => {
    const loaded = await loadSong(`${BASE}song.json`, { fetch: fakeServer().fetch });
    expect(loaded.song.id).toBe("fixture-song");
  });
});

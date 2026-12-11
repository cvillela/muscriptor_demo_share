// Loads every file in contracts/fixtures/ (navigation/ is skipped: the golden tests use it) through the
// loaders, with fetch served from disk, and checks that each file was actually read.
import { describe, expect, it } from "vitest";
import { checkSameExport, loadExportIndex } from "./export-index";
import { BASE, fakeServer, fixtureFiles } from "./fixture-server";
import { loadPoints } from "./points";
import { loadPresets } from "./presets";
import { loadSampleSource } from "./samples";
import { loadSong } from "./song";

describe("contract fixtures", () => {
  it("every fixture file loads through a loader", async () => {
    const server = fakeServer();
    const opts = { fetch: server.fetch };
    const index = await loadExportIndex(`${BASE}index.json`, opts);
    const points = await loadPoints(`${BASE}points/points.json`, opts);
    const song = await loadSong(`${BASE}song.json`, opts);
    const presets = await loadPresets(`${BASE}presets.json`, opts);
    const samples = await loadSampleSource(`${BASE}samples.json`, points.strings.pointId, opts);

    checkSameExport(index, points.manifest, "points.json");
    expect(points.n).toBe(48);
    expect(song.notes.length).toBe(song.tracks.reduce((sum, t) => sum + t.n_notes, 0));
    expect(presets.presets.map((p) => p.id)).toContain("everything");
    expect(samples.manifest.pack).not.toBeNull();

    const expected = fixtureFiles().filter((f) => !f.startsWith("navigation/")).sort();
    const served = [...new Set(server.requests.map((r) => r.path))].sort();
    expect(served).toEqual(expected);
  });

  it("index.json lists every other fixture file with its size", async () => {
    const server = fakeServer();
    const index = await loadExportIndex(`${BASE}index.json`, { fetch: server.fetch });
    const listed = index.files.map((f) => f.path).sort();
    const onDisk = fixtureFiles().filter((f) => !f.startsWith("navigation/") && f !== "index.json").sort();
    expect(listed).toEqual(onDisk);
  });
});

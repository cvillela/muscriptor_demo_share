import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { BASE, fakeServer, fixtureBytes, fixtureJson } from "./fixture-server";
import { binaryPaths, decodePoints, loadPoints, type PointsFiles } from "./points";
import { validatePointsManifest } from "./points-manifest";
import type { RawStringTables } from "./points-strings";

const URL = `${BASE}points/points.json`;
type Json = Record<string, unknown>;

function manifest(): Json {
  return structuredClone(fixtureJson("points/points.json")) as Json;
}

function files(): { binary: Map<string, ArrayBuffer>; strings: Record<keyof RawStringTables, unknown> } {
  const m = validatePointsManifest(manifest());
  const binary = new Map(binaryPaths(m).map((p) => [p, fixtureBytes(`points/${p}`).buffer]));
  const strings = {
    point_id: fixtureJson("points/point_id.json"),
    instruments: fixtureJson("points/instruments.json"),
    groups: fixtureJson("points/groups.json"),
  };
  return { binary, strings };
}

function decodeError(json: Json, f: PointsFiles = files()): string {
  try {
    decodePoints(json, f);
  } catch (err) {
    expect(err).toBeInstanceOf(ContractError);
    return (err as Error).message;
  }
  throw new Error("expected a ContractError");
}

function withByte(column: string, row: number, value: number): PointsFiles {
  const f = files();
  const bytes = new Uint8Array((f.binary.get(`${column}.bin`) as ArrayBuffer).slice(0));
  bytes[row] = value;
  f.binary.set(`${column}.bin`, bytes.buffer);
  return f;
}

describe("decodePoints", () => {
  it("wraps every file in a zero-copy typed array", () => {
    const f = files();
    const table = decodePoints(manifest(), f);
    expect(table.n).toBe(48);
    expect(table.columns.groupId).toBeInstanceOf(Uint8Array);
    expect(table.columns.instrument).toBeInstanceOf(Uint16Array);
    expect(table.columns.groupId.buffer).toBe(f.binary.get("group_id.bin"));
    const map3d = table.maps.get("example_l6_3d");
    expect(map3d?.coords).toBeInstanceOf(Float32Array);
    expect(map3d?.coords.length).toBe(48 * 3);
    expect(table.pointIndex.get(table.strings.pointId[5] as string)).toBe(5);
  });

  it("exposes PointInfo objects built from the columns", () => {
    const table = decodePoints(manifest(), files());
    const { info, columns } = table;
    expect(info.length).toBe(48);
    expect(Array.isArray(info)).toBe(true);
    expect(info[47]).toBe(info[47]);
    expect(info[48]).toBeUndefined();
    for (let i = 0; i < 48; i++) {
      const p = info[i];
      expect(p?.isDrum).toBe(columns.isDrum[i] === 1);
      expect([p?.rangeLow, p?.rangeHigh, p?.homePitch]).toEqual([columns.rangeLow[i], columns.rangeHigh[i], columns.homePitch[i]]);
    }
    expect(info.filter((p) => p.isDrum).length).toBe(columns.isDrum.reduce((a, b) => a + b, 0));
    expect(() => {
      (info as unknown as Json)[0] = {};
    }).toThrow(TypeError);
  });

  it("keeps extra columns in their manifest dtype", () => {
    const json = manifest();
    (json.columns as Json).loudness = { file: "loudness.bin", dtype: "float32", shape: [48] };
    const f = files();
    f.binary.set("loudness.bin", new Float32Array(48).fill(0.5).buffer);
    const table = decodePoints(json, f);
    expect(table.extra.get("loudness")).toBeInstanceOf(Float32Array);
  });
});

describe("decodePoints rejects bad inputs", () => {
  it("a column whose byte length does not match n", () => {
    const f = files();
    f.binary.set("group_id.bin", new ArrayBuffer(47));
    expect(decodeError(manifest(), f)).toBe(
      "points column group_id (group_id.bin): expected 48 uint8 values = 48 bytes, got 47 bytes",
    );
  });

  it("a wrong dtype for a named column", () => {
    const json = manifest();
    ((json.columns as Json).instrument as Json).dtype = "uint8";
    expect(decodeError(json)).toBe('points.json: .columns.instrument.dtype: must be "uint16"');
  });

  it("an unknown dtype, unknown keys and wrong shapes", () => {
    const json = manifest();
    (json.columns as Json).extra = { file: "x.bin", dtype: "float64", shape: [48] };
    expect(decodeError(json)).toContain(".columns.extra.dtype: must be one of");
    expect(decodeError({ ...manifest(), colour: "red" })).toBe('points.json: (top level): unknown key "colour"');
    const shaped = manifest();
    ((shaped.columns as Json).is_drum as Json).shape = [48, 1];
    expect(decodeError(shaped)).toContain("column is_drum must have shape [48]");
  });

});

describe("decodePoints rejects bad tables and rows", () => {
  it("a map file of the wrong size", () => {
    const f = files();
    f.binary.set("map_example_l6_2d.bin", new ArrayBuffer(48 * 4));
    expect(decodeError(manifest(), f)).toContain("points map example_l6_2d (map_example_l6_2d.bin): expected 96 float32");
  });

  it("rejects a column that could carry source data", () => {
    const json = manifest();
    (json.columns as Json).patch_name = { file: "x.bin", dtype: "uint8", shape: [48] };
    expect(decodeError(json)).toContain("could carry source data");
  });

  it("string tables of the wrong length or with bad ids", () => {
    const f = files();
    f.strings.point_id = (f.strings.point_id as string[]).slice(1);
    expect(decodeError(manifest(), f)).toBe("points strings.point_id: expected 48 entries (n), got 47");
    const g = files();
    (g.strings.point_id as string[])[3] = "has space";
    expect(decodeError(manifest(), g)).toContain("points strings.point_id[3]");
    const h = files();
    h.strings.groups = [{ id: 0, name: "piano", extra: 1 }];
    expect(decodeError(manifest(), h)).toContain('unknown key "extra"');
  });

  it("rows that break the per-row rules", () => {
    expect(decodeError(manifest(), withByte("is_drum", 0, 2))).toContain("points row 0: is_drum is 2");
    expect(decodeError(manifest(), withByte("group_id", 0, 36))).toContain("is_drum must be 1 exactly when group_id is 36");
    expect(decodeError(manifest(), withByte("drum_note", 0, 36))).toContain("melodic row has drum_note 36");
    expect(decodeError(manifest(), withByte("home_pitch", 0, 200))).toContain("0-127 or 255");
    expect(decodeError(manifest(), withByte("group_id", 0, 5))).toContain("group_id 5 is not in strings.groups");
  });

  it("an index outside a lookup table", () => {
    const f = files();
    const instrument = new Uint16Array((f.binary.get("instrument.bin") as ArrayBuffer).slice(0));
    instrument[4] = 99;
    f.binary.set("instrument.bin", instrument.buffer);
    expect(decodeError(manifest(), f)).toBe("points row 4: instrument 99 is outside strings.instruments");
  });
});

describe("loadPoints", () => {
  it("fetches the manifest and every file it names", async () => {
    const server = fakeServer();
    const table = await loadPoints(URL, { fetch: server.fetch });
    expect(table.maps.size).toBe(2);
    expect(server.requests.length).toBe(1 + 9 + 3);
  });

  it("fails clearly when a column file is truncated on the server", async () => {
    const server = fakeServer();
    server.override("points/range_low.bin", new Uint8Array(40));
    await expect(loadPoints(URL, { fetch: server.fetch })).rejects.toThrow(/range_low .* got 40 bytes/);
  });
});

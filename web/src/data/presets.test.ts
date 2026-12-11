import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { BASE, fakeServer, fixtureJson } from "./fixture-server";
import { loadPresets, validatePresetLibrary } from "./presets";

type Json = Record<string, unknown>;

const EMPTY_FILTER = {
  group_id: null, is_drum: null, drum_note: null, instrument_key: null, point_id: null, near: null,
};

function library(): Json {
  return structuredClone(fixtureJson("presets.json")) as Json;
}

function presetsOf(lib: Json): Json[] {
  return lib.presets as Json[];
}

function errorOf(value: unknown): string {
  try {
    validatePresetLibrary(value);
  } catch (err) {
    expect(err).toBeInstanceOf(ContractError);
    return (err as Error).message;
  }
  throw new Error("expected a ContractError");
}

describe("validatePresetLibrary", () => {
  it("accepts the fixture library", () => {
    const lib = validatePresetLibrary(library());
    expect(lib.presets.map((p) => p.id)).toEqual(["everything", "no-drums", "bass-and-kicks", "near-violin"]);
    expect(lib.presets[3]?.include[0]?.near?.count).toBe(10);
  });

  it("rejects an empty FilterSet", () => {
    const lib = library();
    presetsOf(lib)[0]!.include = [EMPTY_FILTER];
    expect(errorOf(lib)).toBe("presets.json: presets[0] (everything).include[0]: a FilterSet must set at least one field");
  });

  it("rejects Near without max_cost or count", () => {
    const lib = library();
    presetsOf(lib)[0]!.exclude = [{ ...EMPTY_FILTER, near: { seeds: ["a"], max_cost: null, count: null } }];
    expect(errorOf(lib)).toContain("exclude[0].near: Near needs max_cost or count");
  });

  it("rejects duplicate ids", () => {
    const lib = library();
    presetsOf(lib)[1]!.id = "everything";
    expect(errorOf(lib)).toBe('presets.json: presets[1]: duplicate preset id "everything"');
  });

  it("rejects unknown keys, missing keys and out-of-range values", () => {
    const a = library();
    presetsOf(a)[1]!.colour = "red";
    expect(errorOf(a)).toBe('presets.json: .presets[1]: unknown key "colour"');
    const b = library();
    delete presetsOf(b)[1]!.builtin;
    expect(errorOf(b)).toBe('presets.json: .presets[1]: missing key "builtin"');
    const c = library();
    presetsOf(c)[0]!.include = [{ ...EMPTY_FILTER, group_id: [37] }];
    expect(errorOf(c)).toBe("presets.json: .presets[0].include[0].group_id[0]: must be <= 36, got 37");
    const d = library();
    presetsOf(d)[0]!.include = [{ ...EMPTY_FILTER, point_id: [] }];
    expect(errorOf(d)).toContain(".include[0].point_id: must have at least 1 items");
    const e = library();
    presetsOf(e)[0]!.id = "Bad Id";
    expect(errorOf(e)).toContain(".presets[0].id:");
    expect(errorOf({ version: 0, presets: [] })).toBe("presets.json: .version: must be >= 1, got 0");
  });

  it("rejects a missing field inside a FilterSet (writers dump full objects)", () => {
    const lib = library();
    const partial: Json = { ...EMPTY_FILTER, is_drum: true };
    delete partial.near;
    presetsOf(lib)[0]!.include = [partial];
    expect(errorOf(lib)).toContain('missing key "near"');
  });
});

describe("loadPresets", () => {
  it("fetches and validates presets.json", async () => {
    const lib = await loadPresets(`${BASE}presets.json`, { fetch: fakeServer().fetch });
    expect(lib.version).toBe(1);
  });
});

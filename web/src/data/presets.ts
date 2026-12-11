// THE preset validator: a PresetLibrary (built-in presets.json, or user presets saved in the same shape)
// checked against the JSON Schema plus the model rules the schema cannot express.
// It checks the contract only; whether point_ids and groups exist in a points table is the caller's call.
import { ContractError } from "./contract-error";
import { type FetchOptions, fetchJson } from "./fetch";
import { checkSchema } from "./schema-check";
import type { FilterSet, Preset, PresetLibrary } from "./types/presets";
import { presetsSchema } from "./types/presets.schema";

export type { FilterSet, Near, Preset, PresetLibrary } from "./types/presets";

const FILTER_FIELDS = ["group_id", "is_drum", "drum_note", "instrument_key", "point_id", "near"] as const;

function checkFilter(filter: FilterSet, where: string): void {
  if (FILTER_FIELDS.every((field) => filter[field] === null)) {
    throw new ContractError(`${where}: a FilterSet must set at least one field`);
  }
  const near = filter.near;
  if (near !== null && near.max_cost === null && near.count === null) {
    throw new ContractError(`${where}.near: Near needs max_cost or count (or both)`);
  }
}

function checkPreset(preset: Preset, i: number, label: string): void {
  const where = `${label}: presets[${i}] (${preset.id})`;
  preset.include.forEach((f, j) => checkFilter(f, `${where}.include[${j}]`));
  preset.exclude.forEach((f, j) => checkFilter(f, `${where}.exclude[${j}]`));
}

/**
 * Validates a parsed preset library and returns it typed. Throws a ContractError naming the preset and
 * the failing field on unknown keys, missing keys, bad values, empty FilterSets, Near without a limit
 * or duplicate preset ids.
 */
export function validatePresetLibrary(json: unknown, label = "presets.json"): PresetLibrary {
  const library = checkSchema<PresetLibrary>(json, presetsSchema, label);
  const seen = new Set<string>();
  library.presets.forEach((preset, i) => {
    if (seen.has(preset.id)) throw new ContractError(`${label}: presets[${i}]: duplicate preset id "${preset.id}"`);
    seen.add(preset.id);
    checkPreset(preset, i, label);
  });
  return library;
}

export async function loadPresets(url: string, opts: FetchOptions = {}): Promise<PresetLibrary> {
  return validatePresetLibrary(await fetchJson(url, opts), url);
}

// points.json: the JSON Schema check plus the model rules the schema cannot express.
import { ContractError } from "./contract-error";
import { checkSchema } from "./schema-check";
import type { BinaryFile, MapCoords, PointsManifest } from "./types/points";
import { pointsSchema } from "./types/points.schema";

/** The required columns, in the order they are fetched. */
export const NAMED_COLUMNS = [
  "group_id", "is_drum", "home_pitch", "range_low", "range_high", "drum_note", "instrument",
] as const;

/** no column may carry source data. */
const SOURCE_COLUMN = /source|licen[cs]e|path|name|download/i;

function checkColumnShapes(manifest: PointsManifest): void {
  for (const [name, column] of Object.entries(manifest.columns) as [string, BinaryFile][]) {
    if (SOURCE_COLUMN.test(name)) throw new ContractError(`points.json: column ${name} could carry source data`);
    if (column.shape.length !== 1 || column.shape[0] !== manifest.n) {
      throw new ContractError(`points.json: column ${name} must have shape [${manifest.n}], got [${column.shape.join(", ")}]`);
    }
  }
}

function checkMaps(manifest: PointsManifest): void {
  for (const [id, map] of Object.entries(manifest.maps) as [string, MapCoords][]) {
    if (map.layers.length > 0 && !map.layers.includes(map.layer)) {
      throw new ContractError(`points.json: map ${id}: layers must include layer ${map.layer}`);
    }
  }
}

/** Validates a parsed points.json. */
export function validatePointsManifest(json: unknown): PointsManifest {
  const manifest = checkSchema<PointsManifest>(json, pointsSchema, "points.json");
  checkColumnShapes(manifest);
  checkMaps(manifest);
  return manifest;
}

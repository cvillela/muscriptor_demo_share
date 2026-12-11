// index.json, the top of an export: every file with its path, sha256 and size. The points and graph
// manifests of one export carry its export_id, so files from different exports cannot be mixed.
import { ContractError } from "./contract-error";
import { type FetchOptions, fetchJson } from "./fetch";
import { checkSchema } from "./schema-check";
import type { ExportIndex } from "./types/export-index";
import { exportIndexSchema } from "./types/export-index.schema";
import type { GraphManifest } from "./types/graph";
import type { PointsManifest } from "./types/points";

export function validateExportIndex(json: unknown): ExportIndex {
  return checkSchema<ExportIndex>(json, exportIndexSchema, "index.json");
}

/** Throws when a manifest's export_id is not the index's (a graph built outside an export has null). */
export function checkSameExport(index: ExportIndex, manifest: PointsManifest | GraphManifest, label: string): void {
  if (manifest.export_id !== index.export_id) {
    throw new ContractError(`${label} is from export "${manifest.export_id}", index.json from "${index.export_id}"`);
  }
}

export async function loadExportIndex(url: string, opts: FetchOptions = {}): Promise<ExportIndex> {
  return validateExportIndex(await fetchJson(url, opts));
}

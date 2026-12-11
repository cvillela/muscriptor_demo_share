// The points table's JSON string tables .
import { ContractError } from "./contract-error";

export interface GroupEntry {
  readonly id: number;
  readonly name: string;
}

export interface PointStrings {
  /** string[n]: opaque public id of each point, unique, 16 lowercase hex characters. */
  readonly pointId: readonly string[];
  /** Instrument keys (`gm:0`, `group:32`, `drum:36`, ...), looked up by the `instrument` column. */
  readonly instruments: readonly string[];
  /** Every dataset group id that appears in `group_id`. */
  readonly groups: readonly GroupEntry[];
}

export interface RawStringTables {
  readonly point_id: unknown;
  readonly instruments: unknown;
  readonly groups: unknown;
}

const POINT_ID = /^[0-9a-f]{16}$/;

function stringArray(json: unknown, label: string, length: number | null): string[] {
  if (!Array.isArray(json)) throw new ContractError(`${label}: expected an array of strings`);
  if (length !== null && json.length !== length) {
    throw new ContractError(`${label}: expected ${length} entries (n), got ${json.length}`);
  }
  const bad = json.findIndex((v) => typeof v !== "string");
  if (bad >= 0) throw new ContractError(`${label}[${bad}]: expected a string`);
  return json as string[];
}

function groupEntry(value: unknown, label: string): GroupEntry {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContractError(`${label}: expected {id, name}`);
  }
  const extra = Object.keys(value).find((k) => k !== "id" && k !== "name");
  if (extra !== undefined) throw new ContractError(`${label}: unknown key "${extra}"`);
  const { id, name } = value as Record<string, unknown>;
  if (!Number.isInteger(id) || (id as number) < 0 || (id as number) > 254) {
    throw new ContractError(`${label}.id: expected a group id 0-254`);
  }
  if (typeof name !== "string") throw new ContractError(`${label}.name: expected a string`);
  return value as GroupEntry;
}

function groupTable(json: unknown, label: string): GroupEntry[] {
  if (!Array.isArray(json)) throw new ContractError(`${label}: expected an array of {id, name}`);
  const groups = json.map((v, i) => groupEntry(v, `${label}[${i}]`));
  if (new Set(groups.map((g) => g.id)).size !== groups.length) throw new ContractError(`${label}: duplicate group id`);
  return groups;
}

/** point_id -> row; also checks that ids are unique and 16 lowercase hex characters. */
export function pointIndex(pointIds: readonly string[], label: string): Map<string, number> {
  const index = new Map<string, number>();
  for (let i = 0; i < pointIds.length; i++) {
    const id = pointIds[i] as string;
    if (!POINT_ID.test(id)) throw new ContractError(`${label}[${i}]: "${id}" is not 16 lowercase hex characters`);
    if (index.has(id)) throw new ContractError(`${label}[${i}]: duplicate point_id "${id}"`);
    index.set(id, i);
  }
  return index;
}

/** Checks the parsed string tables of a points table with `n` rows. */
export function checkStringTables(raw: RawStringTables, n: number): PointStrings {
  return {
    pointId: stringArray(raw.point_id, "points strings.point_id", n),
    instruments: stringArray(raw.instruments, "points strings.instruments", null),
    groups: groupTable(raw.groups, "points strings.groups"),
  };
}

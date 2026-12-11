// Checks a parsed JSON value against one of the contract's JSON Schemas (the consts generated into
// types/*.schema.ts), so the browser rejects exactly what the pydantic models reject at the schema level:
// unknown keys, missing keys, wrong types, out-of-range numbers. Only the keywords the contract uses are
// supported; any other keyword throws, so a contract change cannot slip past unchecked.
// Successful checks allocate nothing per value, so long note arrays stay cheap.
import { ContractError } from "./contract-error";

export type SchemaNode = { readonly [keyword: string]: unknown };

interface Fail {
  path: (string | number)[];
  message: string;
}

const CHECKED = new Set([
  "$ref", "anyOf", "type", "const", "enum", "properties", "required", "additionalProperties", "items",
  "minItems", "minimum", "maximum", "exclusiveMinimum", "minLength", "pattern", "format",
]);
const ANNOTATIONS = new Set(["title", "description", "default", "$defs"]);
const vetted = new WeakSet<SchemaNode>();
const patterns = new WeakMap<SchemaNode, RegExp>();

function fail(message: string): Fail {
  return { path: [], message };
}

function vet(schema: SchemaNode): void {
  if (vetted.has(schema)) return;
  for (const keyword of Object.keys(schema)) {
    if (!CHECKED.has(keyword) && !ANNOTATIONS.has(keyword)) {
      throw new Error(`schema-check: unsupported JSON Schema keyword "${keyword}"`);
    }
  }
  vetted.add(schema);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case "integer": return Number.isInteger(value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "object": return isObject(value);
    case "array": return Array.isArray(value);
    case "null": return value === null;
    default: return typeof value === type;
  }
}

function resolve(root: SchemaNode, ref: string): SchemaNode {
  const prefix = "#/$defs/";
  const defs = root.$defs as Record<string, SchemaNode> | undefined;
  const target = ref.startsWith(prefix) ? defs?.[ref.slice(prefix.length)] : undefined;
  if (target === undefined) throw new Error(`schema-check: cannot resolve $ref "${ref}"`);
  return target;
}

function branchType(branch: SchemaNode, root: SchemaNode): string | undefined {
  const target = branch.$ref !== undefined ? resolve(root, branch.$ref as string) : branch;
  return target.type as string | undefined;
}

function checkAnyOf(value: unknown, branches: SchemaNode[], root: SchemaNode): Fail | null {
  let fitting: Fail | null = null;
  for (const branch of branches) {
    const result = visit(value, branch, root);
    if (result === null) return null;
    // The error of the branch whose type fits the value says what is actually wrong.
    const type = branchType(branch, root);
    if (fitting === null && type !== undefined && hasType(value, type)) fitting = result;
  }
  if (fitting !== null) return fitting;
  const types = branches.map((b) => branchType(b, root) ?? "?").join(" or ");
  return fail(`expected ${types}, got ${typeName(value)}`);
}

function checkScalar(value: unknown, s: SchemaNode): Fail | null {
  if (s.const !== undefined && value !== s.const) return fail(`must be ${JSON.stringify(s.const)}`);
  if (s.enum !== undefined && !(s.enum as unknown[]).includes(value)) {
    return fail(`must be one of ${JSON.stringify(s.enum)}, got ${JSON.stringify(value)}`);
  }
  if (typeof value === "number") {
    if (s.minimum !== undefined && value < (s.minimum as number)) return fail(`must be >= ${s.minimum}, got ${value}`);
    if (s.maximum !== undefined && value > (s.maximum as number)) return fail(`must be <= ${s.maximum}, got ${value}`);
    const exMin = s.exclusiveMinimum as number | undefined;
    if (exMin !== undefined && value <= exMin) return fail(`must be > ${exMin}, got ${value}`);
  }
  if (typeof value === "string") return checkString(value, s);
  return null;
}

function checkString(value: string, s: SchemaNode): Fail | null {
  if (s.minLength !== undefined && value.length < (s.minLength as number)) {
    return fail(`must have at least ${s.minLength} characters`);
  }
  if (s.pattern !== undefined) {
    let re = patterns.get(s);
    if (re === undefined) patterns.set(s, (re = new RegExp(s.pattern as string, "u")));
    if (!re.test(value)) return fail(`${JSON.stringify(value)} does not match ${s.pattern}`);
  }
  if (s.format === "date-time" && Number.isNaN(Date.parse(value))) return fail(`${JSON.stringify(value)} is not a date-time`);
  return null;
}

function checkArray(value: unknown[], s: SchemaNode, root: SchemaNode): Fail | null {
  if (s.minItems !== undefined && value.length < (s.minItems as number)) {
    return fail(`must have at least ${s.minItems} items`);
  }
  const items = s.items as SchemaNode | undefined;
  if (items === undefined) return null;
  for (let i = 0; i < value.length; i++) {
    const result = visit(value[i], items, root);
    if (result !== null) {
      result.path.unshift(i);
      return result;
    }
  }
  return null;
}

function checkObject(value: Record<string, unknown>, s: SchemaNode, root: SchemaNode): Fail | null {
  const props = (s.properties ?? {}) as Record<string, SchemaNode>;
  for (const key of (s.required ?? []) as string[]) {
    if (!(key in value)) return fail(`missing key "${key}"`);
  }
  const extra = s.additionalProperties as SchemaNode | boolean | undefined;
  for (const key of Object.keys(value)) {
    const sub = Object.hasOwn(props, key) ? props[key] : extra;
    if (sub === false) return fail(`unknown key "${key}"`);
    if (sub === undefined || sub === true) continue;
    const result = visit(value[key], sub, root);
    if (result !== null) {
      result.path.unshift(key);
      return result;
    }
  }
  return null;
}

function visit(value: unknown, s: SchemaNode, root: SchemaNode): Fail | null {
  vet(s);
  if (s.$ref !== undefined) {
    const result = visit(value, resolve(root, s.$ref as string), root);
    if (result !== null) return result;
  }
  if (s.anyOf !== undefined) {
    const result = checkAnyOf(value, s.anyOf as SchemaNode[], root);
    if (result !== null) return result;
  }
  if (s.type !== undefined && !hasType(value, s.type as string)) {
    return fail(`expected ${s.type as string}, got ${typeName(value)}`);
  }
  if (Array.isArray(value)) return checkArray(value, s, root);
  if (isObject(value)) return checkObject(value, s, root);
  return checkScalar(value, s);
}

function formatPath(path: (string | number)[]): string {
  return path.map((p) => (typeof p === "number" ? `[${p}]` : `.${p}`)).join("") || "(top level)";
}

/** Throws a ContractError naming `label` and the failing path, or returns `value` typed as T. */
export function checkSchema<T>(value: unknown, schema: SchemaNode, label: string): T {
  const result = visit(value, schema, schema);
  if (result !== null) throw new ContractError(`${label}: ${formatPath(result.path)}: ${result.message}`);
  return value as T;
}

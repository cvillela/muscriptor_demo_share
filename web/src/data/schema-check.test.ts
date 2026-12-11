import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { checkSchema, type SchemaNode } from "./schema-check";

const schema: SchemaNode = {
  $defs: {
    Item: {
      type: "object", additionalProperties: false, required: ["id", "size"],
      properties: { id: { type: "string", pattern: "^[a-z]+$" }, size: { type: "integer", minimum: 1, maximum: 9 } },
    },
  },
  type: "object",
  additionalProperties: false,
  required: ["items", "kind", "note"],
  properties: {
    items: { type: "array", minItems: 1, items: { $ref: "#/$defs/Item" } },
    kind: { enum: ["a", "b"], type: "string" },
    note: { anyOf: [{ type: "string", minLength: 2 }, { type: "null" }], default: null },
    scale: { type: "number", exclusiveMinimum: 0 },
    tags: { type: "object", additionalProperties: { type: "string" } },
    flag: { const: true, type: "boolean" },
  },
};

const ok = () => ({ items: [{ id: "abc", size: 3 }], kind: "a", note: null });

function errorOf(value: unknown): string {
  try {
    checkSchema(value, schema, "test.json");
  } catch (err) {
    expect(err).toBeInstanceOf(ContractError);
    return (err as Error).message;
  }
  throw new Error("expected a ContractError");
}

describe("checkSchema", () => {
  it("accepts a valid value and returns it", () => {
    const value = { ...ok(), note: "hi", scale: 0.5, tags: { x: "y" }, flag: true };
    expect(checkSchema(value, schema, "test.json")).toBe(value);
  });

  it("rejects unknown and missing keys with their path", () => {
    expect(errorOf({ ...ok(), extra: 1 })).toBe('test.json: (top level): unknown key "extra"');
    expect(errorOf({ ...ok(), items: [{ id: "abc", size: 3, more: 1 }] })).toBe('test.json: .items[0]: unknown key "more"');
    expect(errorOf({ items: [], kind: "a" })).toContain('missing key "note"');
  });

  it("checks types, ranges, enums, consts and patterns", () => {
    expect(errorOf({ ...ok(), items: [{ id: "abc", size: 1.5 }] })).toBe("test.json: .items[0].size: expected integer, got number");
    expect(errorOf({ ...ok(), items: [{ id: "abc", size: 10 }] })).toContain("must be <= 9");
    expect(errorOf({ ...ok(), items: [{ id: "ABC", size: 1 }] })).toContain("does not match");
    expect(errorOf({ ...ok(), kind: "c" })).toContain('must be one of ["a","b"]');
    expect(errorOf({ ...ok(), scale: 0 })).toContain("must be > 0");
    expect(errorOf({ ...ok(), flag: false })).toContain("must be true");
    expect(errorOf({ ...ok(), items: [] })).toContain("at least 1 items");
    expect(errorOf({ ...ok(), tags: { x: 1 } })).toBe("test.json: .tags.x: expected string, got integer");
  });

  it("reports the anyOf branch that fits the value", () => {
    expect(errorOf({ ...ok(), note: "x" })).toBe("test.json: .note: must have at least 2 characters");
    expect(errorOf({ ...ok(), note: 3 })).toBe("test.json: .note: expected string or null, got integer");
  });

  it("treats non-finite numbers as invalid", () => {
    expect(errorOf({ ...ok(), scale: Number.POSITIVE_INFINITY })).toContain("expected number");
  });

  it("throws on keywords it does not implement", () => {
    expect(() => checkSchema({}, { type: "object", maxProperties: 3 }, "x")).toThrow(/unsupported JSON Schema keyword "maxProperties"/);
  });
});

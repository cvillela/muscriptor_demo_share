import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { BASE, fakeServer, fixtureJson } from "./fixture-server";
import { createSampleSource, fillTemplate, loadSampleSource, parsePackIndex, validateSampleManifest } from "./samples";
import type { SampleManifest } from "./types/samples";

const IDS = ["0123456789abcdef", "fedcba9876543210"];
const never = () => new AbortController().signal;

function manifest(over: Partial<SampleManifest> = {}): SampleManifest {
  return validateSampleManifest({ ...(fixtureJson("samples.json") as object), ...over });
}

describe("fillTemplate", () => {
  it("substitutes point_id verbatim, slashes included", () => {
    expect(fillTemplate("samples/{point_id}/{pitch}.wav", "0123456789abcdef", 60)).toBe("samples/0123456789abcdef/60.wav");
  });
});

describe("validateSampleManifest", () => {
  it("rejects a template without {pitch} and unknown keys", () => {
    expect(() => manifest({ url_template: "s/{point_id}.wav" })).toThrow(ContractError);
    expect(() => validateSampleManifest({ ...(fixtureJson("samples.json") as object), codec: "opus" })).toThrow(
      'unknown key "codec"',
    );
  });
});

describe("SampleSource, one file per sample", () => {
  it("fetches url_template relative to samples.json", async () => {
    const server = fakeServer();
    server.override("samples/fedcba9876543210/64.wav", new Uint8Array([9, 9, 9]));
    const source = createSampleSource(manifest({ pack: null }), IDS, `${BASE}samples.json`, { fetch: server.fetch });
    const bytes = await source.load(1, 64, never());
    expect(bytes.byteLength).toBe(3);
    expect(server.requests[0]).toEqual({ path: "samples/fedcba9876543210/64.wav", range: null });
  });

  it("rejects unknown points and pitches", async () => {
    const source = createSampleSource(manifest({ pack: null }), IDS, `${BASE}samples.json`, { fetch: fakeServer().fetch });
    await expect(source.load(5, 60, never())).rejects.toThrow(RangeError);
    await expect(source.load(0, 128, never())).rejects.toThrow(RangeError);
  });
});

describe("SampleSource, packed (Range requests)", () => {
  const pack = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  function packedServer() {
    const server = fakeServer();
    server.override("packs/0123456789abcdef.bin", pack);
    server.override("packs/0123456789abcdef.json", { "60": [0, 4], "61": [4, 6] });
    return server;
  }

  it("reads the index once per sound and fetches each pitch as a byte range", async () => {
    const server = packedServer();
    const source = createSampleSource(manifest(), IDS, `${BASE}samples.json`, { fetch: server.fetch });
    const [a, b] = await Promise.all([source.load(0, 60, never()), source.load(0, 61, never())]);
    expect([...new Uint8Array(a)]).toEqual([0, 1, 2, 3]);
    expect([...new Uint8Array(b)]).toEqual([4, 5, 6, 7, 8, 9]);
    expect(server.requests.filter((r) => r.path === "packs/0123456789abcdef.json")).toHaveLength(1);
    expect(server.requests.filter((r) => r.range !== null).map((r) => r.range).sort()).toEqual(["bytes=0-3", "bytes=4-9"]);
  });

  it("fails clearly on a pitch the pack lacks", async () => {
    const source = createSampleSource(manifest(), IDS, `${BASE}samples.json`, { fetch: packedServer().fetch });
    await expect(source.load(0, 62, never())).rejects.toThrow("pack of 0123456789abcdef has no pitch 62");
  });

  it("cancels a load whose signal aborts", async () => {
    const source = createSampleSource(manifest(), IDS, `${BASE}samples.json`, { fetch: packedServer().fetch });
    const controller = new AbortController();
    controller.abort(new Error("gone"));
    await expect(source.load(0, 60, controller.signal)).rejects.toThrow("gone");
  });

  it("retries the index after a failure instead of caching it", async () => {
    const server = packedServer();
    server.fail("packs/0123456789abcdef.json", 404);
    const source = createSampleSource(manifest(), IDS, `${BASE}samples.json`, { fetch: server.fetch });
    await expect(source.load(0, 60, never())).rejects.toThrow(/HTTP 404/);
    expect((await source.load(0, 60, never())).byteLength).toBe(4);
  });
});

describe("parsePackIndex", () => {
  it("rejects keys that are not pitches and malformed ranges", () => {
    expect(() => parsePackIndex({ "60.5": [0, 1] }, "i")).toThrow("not a MIDI pitch");
    expect(() => parsePackIndex({ "60": [0, 0] }, "i")).toThrow("[byte_offset >= 0, byte_length >= 1]");
    expect(() => parsePackIndex([], "i")).toThrow(ContractError);
  });
});

describe("loadSampleSource", () => {
  it("loads samples.json and builds a source over it", async () => {
    const server = fakeServer();
    const { manifest: m, source } = await loadSampleSource(`${BASE}samples.json`, IDS, { fetch: server.fetch });
    expect(m.format).toContain("wav");
    expect(typeof source.load).toBe("function");
  });
});

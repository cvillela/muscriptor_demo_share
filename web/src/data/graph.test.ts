import { describe, expect, it } from "vitest";
import { Graph } from "../engine/navigation/graph";
import { ContractError } from "./contract-error";
import { BASE, fakeServer, fixtureBytes, fixtureJson } from "./fixture-server";
import { checkGraphMatchesPoints, decodeGraph, loadGraph, validateGraphManifest } from "./graph";
import { validatePointsManifest } from "./points-manifest";

const DIR = "navigation/graph";
type Json = Record<string, unknown>;

function manifest(over: Json = {}): Json {
  return { ...(fixtureJson(`${DIR}/graph.json`) as Json), ...over };
}

function buffers() {
  const read = (name: string) => fixtureBytes(`${DIR}/${name}.bin`).buffer;
  return { offsets: read("offsets"), indices: read("indices"), dcos: read("dcos"), sigma: read("sigma") };
}

describe("decodeGraph", () => {
  it("returns buffers that the navigation engine's Graph accepts", () => {
    const { manifest: m, buffers: b } = decodeGraph(manifest(), buffers());
    const graph = new Graph(b);
    expect(graph.n).toBe(m.n);
    expect(graph.nnz).toBe(m.nnz);
  });

  it("rejects files whose length does not match n or nnz", () => {
    const b = buffers();
    b.sigma = b.sigma.slice(4);
    expect(() => decodeGraph(manifest(), b)).toThrow("graph sigma (sigma.bin): expected 601 float32 values = 2404 bytes, got 2400 bytes");
    const c = buffers();
    c.indices = c.indices.slice(0, 8);
    expect(() => decodeGraph(manifest(), c)).toThrow(/graph indices .* got 8 bytes/);
  });

  it("rejects impossible counts and unknown keys", () => {
    expect(() => validateGraphManifest(manifest({ nnz: 17431 }))).toThrow("must be even");
    expect(() => validateGraphManifest(manifest({ k0: 30 }))).toThrow("k0 (30) must be <= k (20)");
    expect(() => validateGraphManifest(manifest({ nnz: 100 }))).toThrow(/must lie in \[/);
    expect(() => validateGraphManifest(manifest({ layers: [3] }))).toThrow("layers must include layer 0");
    expect(() => validateGraphManifest(manifest({ metric: "euclidean" }))).toThrow(ContractError);
    expect(() => validateGraphManifest(manifest({ weights: "w.bin" }))).toThrow('unknown key "weights"');
  });
});

describe("checkGraphMatchesPoints", () => {
  const points = validatePointsManifest(fixtureJson("points/points.json"));

  it("needs the same n and, when set, the same export", () => {
    const graph = (over: Json) => validateGraphManifest(manifest({ n: 48, k: 5, k0: 3, nnz: 240, ...over }));
    expect(() => checkGraphMatchesPoints(graph({}), points)).not.toThrow();
    expect(() => checkGraphMatchesPoints(graph({ export_id: "fixture-export-1" }), points)).not.toThrow();
    expect(() => checkGraphMatchesPoints(graph({ export_id: "other" }), points)).toThrow(/from export "other"/);
    expect(() => checkGraphMatchesPoints(validateGraphManifest(manifest()), points)).toThrow("n = 601");
  });
});

describe("loadGraph", () => {
  it("fetches the manifest and its four files", async () => {
    const server = fakeServer();
    server.override("g/graph.json", manifest({ files: {
      offsets: "../navigation/graph/offsets.bin", indices: "../navigation/graph/indices.bin",
      dcos: "../navigation/graph/dcos.bin", sigma: "../navigation/graph/sigma.bin",
    } }));
    const loaded = await loadGraph(`${BASE}g/graph.json`, { fetch: server.fetch });
    expect(new Graph(loaded.buffers).n).toBe(601);
    expect(server.requests.map((r) => r.path).sort()).toEqual([
      "g/graph.json", "navigation/graph/dcos.bin", "navigation/graph/indices.bin",
      "navigation/graph/offsets.bin", "navigation/graph/sigma.bin",
    ]);
  });
});

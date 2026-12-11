import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { layerViews, loadManifest } from "./release-maps";

describe("layerViews", () => {
  it("splits [layers][n][3] into zero-copy views per layer", () => {
    const data = new Float32Array(2 * 4 * 3).map((_, i) => i);
    const v = layerViews(data.buffer, 2, 4, "t");
    expect(v).toHaveLength(2);
    expect(v[1]![0]).toBe(12);
    expect(v[0]!.buffer).toBe(data.buffer);
  });
  it("rejects a buffer of the wrong size", () => {
    expect(() => layerViews(new ArrayBuffer(10), 2, 4, "t")).toThrow(ContractError);
  });
});

describe("loadManifest", () => {
  const fake = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
  it("accepts a valid manifest", async () => {
    const m = await loadManifest("/x", { fetch: fake({ n: 3, layers: [1, 13], default_layer: 13, maps: {} }) });
    expect(m.default_layer).toBe(13);
  });
  it("rejects a default layer that is not one of the layers", async () => {
    await expect(loadManifest("/x", { fetch: fake({ n: 3, layers: [1], default_layer: 13, maps: {} }), retries: 0 })).rejects.toThrow(ContractError);
  });
});

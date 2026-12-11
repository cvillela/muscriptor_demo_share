import { describe, expect, it } from "vitest";
import { chord, edgeCost } from "./cost";
import { Graph, type GraphBuffers, type RowSpan } from "./graph";

// Path graph 0 - 1 - 2 (symmetric CSR).
function buffers(indices = [1, 0, 2, 1]): GraphBuffers {
  return {
    offsets: new Int32Array([0, 1, 3, 4]).buffer,
    indices: new Int32Array(indices).buffer,
    dcos: new Float32Array([0.01, 0.01, 0.02, 0.02]).buffer,
    sigma: new Float32Array([0.1, 0.1, 0.2]).buffer,
  };
}

describe("Graph", () => {
  it("views the buffers without copying and exposes rows", () => {
    const b = buffers();
    const g = new Graph(b);
    expect([g.n, g.nnz, g.maxDegree]).toEqual([3, 4, 2]);
    expect(g.indices.buffer).toBe(b.indices);
    const span: RowSpan = { start: -1, end: -1 };
    expect(g.row(1, span)).toBe(span);
    expect(span).toEqual({ start: 1, end: 3 });
    expect([g.rowStart(2), g.rowEnd(2)]).toEqual([3, 4]);
  });

  it("rejects inconsistent files", () => {
    expect(() => new Graph(buffers([1, 0, 2, 7]))).toThrow(/out of range/);
    expect(() => new Graph({ ...buffers(), sigma: new Float32Array(2).buffer })).toThrow(/offsets length/);
    expect(() => new Graph({ ...buffers(), dcos: new Float32Array(3).buffer })).toThrow(/lengths differ/);
  });
});

describe("edge cost", () => {
  it("follows the pinned expression, clamps negative dcos and applies the step cap", () => {
    expect(chord(-1e-7)).toBe(0);
    expect(edgeCost(-1e-7, 0.1, 0.1, 3)).toBe(0);
    const d = Math.sqrt(2 * 0.02);
    const suv = Math.sqrt(0.1 * 0.4);
    expect(edgeCost(0.02, 0.1, 0.4, 3)).toBe((d * d) / (2 * (suv * suv) + 1e-12));
    expect(edgeCost(0.5, 0.01, 0.01, 3)).toBe(Infinity);
    expect(edgeCost(0.5, 0.01, 0.01, null)).toBeLessThan(Infinity);
  });
});

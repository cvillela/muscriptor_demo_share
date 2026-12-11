// Heat-kernel edge cost with a step cap (pipeline/navigation/SPEC.md, "Edge cost"). Float64 maths on
// float32 inputs, in exactly the reference's expression order, so costs match Python bit for bit.

import type { Graph } from "./graph";

export const STEP_CAP_DEFAULT = 3.0;
const EPS = 1e-12;

export function chord(d: number): number {
  return Math.sqrt(2.0 * Math.max(d, 0.0));
}

/** Cost of one edge; +Infinity when the step cap rejects it. `stepCap` null = no cap. */
export function edgeCost(dcos: number, sigmaU: number, sigmaV: number, stepCap: number | null): number {
  const delta = Math.sqrt(2.0 * Math.max(dcos, 0.0));
  const suv = Math.sqrt(sigmaU * sigmaV);
  if (stepCap !== null && delta > stepCap * suv) return Infinity;
  return (delta * delta) / (2.0 * (suv * suv) + EPS);
}

/** Per-CSR-entry costs (what the reference's SearchGraph.cost holds): edgeCost for entry j of row u,
 *  +Infinity where the step cap rejects. Built once per graph; 8 bytes per entry. */
export function edgeCostTable(graph: Graph, stepCap: number | null): Float64Array {
  const { n, offsets, indices, dcos, sigma } = graph;
  const out = new Float64Array(graph.nnz);
  for (let u = 0; u < n; u++) {
    const su = sigma[u] as number;
    const end = offsets[u + 1] as number;
    for (let j = offsets[u] as number; j < end; j++) {
      out[j] = edgeCost(dcos[j] as number, su, sigma[indices[j] as number] as number, stepCap);
    }
  }
  return out;
}

// Test-only: a seeded synthetic graph shaped like the real one (directed kNN → σ from the k0-th neighbour →
// symmetrised union, rows sorted by (dcos, index)), over random points in the unit square. dcos is half
// the squared distance, so the chord is the Euclidean distance. Built with a grid, in well under a second
// for 30,000 nodes. Imported by perf.test.ts only.

import { chord } from "./cost";
import type { GraphBuffers } from "./graph";
import { Mulberry32 } from "./rng";

const K0 = 15;
const SIGMA_FLOOR = 1e-6;

interface Points { xs: Float64Array; ys: Float64Array; grid: number; cellStart: Int32Array; cellItems: Int32Array }

/** Counting sort: elements 0..count-1 grouped by key(e) in [0, buckets), storing value(e). */
function bucket(buckets: number, count: number, key: (e: number) => number,
  value: (e: number) => number): { start: Int32Array; items: Int32Array } {
  const start = new Int32Array(buckets + 1);
  for (let e = 0; e < count; e++) start[key(e) + 1] = (start[key(e) + 1] as number) + 1;
  for (let b = 0; b < buckets; b++) start[b + 1] = (start[b + 1] as number) + (start[b] as number);
  const fill = start.slice(0, buckets);
  const items = new Int32Array(count);
  for (let e = 0; e < count; e++) {
    const b = key(e);
    items[fill[b] as number] = value(e);
    fill[b] = (fill[b] as number) + 1;
  }
  return { start, items };
}

function makePoints(n: number, seed: number): Points {
  const rng = new Mulberry32(seed);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = rng.random();
    ys[i] = rng.random();
  }
  const grid = Math.max(1, Math.floor(Math.sqrt(n / 32)));
  const cellOf = (i: number): number =>
    Math.min(grid - 1, Math.floor((xs[i] as number) * grid)) + grid * Math.min(grid - 1, Math.floor((ys[i] as number) * grid));
  const cells = bucket(grid * grid, n, cellOf, (i) => i);
  const cellStart = cells.start;
  const cellItems = cells.items;
  return { xs, ys, grid, cellStart, cellItems };
}

function pairDcos(p: Points, a: number, b: number): number {
  const dx = (p.xs[a] as number) - (p.xs[b] as number);
  const dy = (p.ys[a] as number) - (p.ys[b] as number);
  return Math.fround((dx * dx + dy * dy) / 2);
}

/** Candidates from the (2r+1)² cells around i's cell, widening until there are more than k. */
function candidates(p: Points, i: number, k: number, out: Int32Array): number {
  const cx = Math.min(p.grid - 1, Math.floor((p.xs[i] as number) * p.grid));
  const cy = Math.min(p.grid - 1, Math.floor((p.ys[i] as number) * p.grid));
  for (let r = 1; ; r++) {
    let count = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(p.grid - 1, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(p.grid - 1, cx + r); x++) {
        const c = x + y * p.grid;
        for (let s = p.cellStart[c] as number; s < (p.cellStart[c + 1] as number); s++) out[count++] = p.cellItems[s] as number;
      }
    }
    if (count > k || r >= p.grid) return count;
  }
}

function sortByDcos(p: Points, i: number, ids: number[]): void {
  ids.sort((a, b) => pairDcos(p, i, a) - pairDcos(p, i, b) || a - b);
}

/** Directed kNN (self excluded) and σ per node. */
function directed(p: Points, n: number, k: number): { knn: Int32Array; sigma: Float32Array } {
  const knn = new Int32Array(n * k);
  const sigma = new Float32Array(n);
  const cand = new Int32Array(n);
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const count = candidates(p, i, k, cand);
    for (let c = 0; c < count; c++) d[c] = pairDcos(p, i, cand[c] as number);
    const threshold = d.subarray(0, count).slice().sort()[Math.min(k, count - 1)] as number;
    const ids: number[] = [];
    for (let c = 0; c < count; c++) if ((d[c] as number) <= threshold && cand[c] !== i) ids.push(cand[c] as number);
    sortByDcos(p, i, ids);
    for (let m = 0; m < k; m++) knn[i * k + m] = ids[m] as number;
    sigma[i] = Math.max(chord(pairDcos(p, i, ids[Math.min(K0, k) - 1] as number)), SIGMA_FLOOR);
  }
  return { knn, sigma };
}

/** Union of the directed lists as CSR, rows sorted by (dcos, index). */
function symmetrise(p: Points, n: number, k: number, knn: Int32Array): Omit<GraphBuffers, "sigma"> {
  const incoming = bucket(n, n * k, (e) => knn[e] as number, (e) => Math.floor(e / k));
  const inStart = incoming.start;
  const inItems = incoming.items;
  const offsets = new Int32Array(n + 1);
  const indices = new Int32Array(2 * n * k);
  const mark = new Int32Array(n).fill(-1);
  let nnz = 0;
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    const add = (j: number): void => {
      if (mark[j] !== i) {
        mark[j] = i;
        row.push(j);
      }
    };
    for (let m = 0; m < k; m++) add(knn[i * k + m] as number);
    for (let s = inStart[i] as number; s < (inStart[i + 1] as number); s++) add(inItems[s] as number);
    sortByDcos(p, i, row);
    for (const j of row) indices[nnz++] = j;
    offsets[i + 1] = nnz;
  }
  const dcos = new Float32Array(nnz);
  for (let i = 0; i < n; i++) {
    for (let j = offsets[i] as number; j < (offsets[i + 1] as number); j++) dcos[j] = pairDcos(p, i, indices[j] as number);
  }
  return { offsets: offsets.buffer, indices: indices.slice(0, nnz).buffer, dcos: dcos.buffer };
}

export function geometricGraph(n: number, k: number, seed: number): GraphBuffers {
  const p = makePoints(n, seed);
  const { knn, sigma } = directed(p, n, k);
  const csr = symmetrise(p, n, k, knn);
  return { offsets: csr.offsets, indices: csr.indices, dcos: csr.dcos, sigma: sigma.buffer as ArrayBuffer };
}

/** The node nearest to (x, y), for picking far-apart endpoints. */
export function nearestPoint(n: number, seed: number, x: number, y: number): number {
  const p = makePoints(n, seed);
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const d = ((p.xs[i] as number) - x) ** 2 + ((p.ys[i] as number) - y) ** 2;
    if (d < bestD) [best, bestD] = [i, d];
  }
  return best;
}

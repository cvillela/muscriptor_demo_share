import { describe, expect, it } from "vitest";
import { MinHeap } from "./heap";
import { Mulberry32 } from "./rng";

function drain(heap: MinHeap): [number, number, number][] {
  const out: [number, number, number][] = [];
  while (heap.size > 0) {
    out.push([heap.peekKey(), heap.peekNode(), heap.peekStep()]);
    heap.pop();
  }
  return out;
}

describe("MinHeap", () => {
  it("pops in (key, node, step) order, ties broken by node then step", () => {
    const heap = new MinHeap(2);
    const entries: [number, number, number][] = [[1, 5, 0], [0.5, 9, 2], [1, 3, 1], [1, 3, 0], [0.5, 9, 1], [2, 0, 0]];
    for (const [k, n, s] of entries) heap.push(k, n, s);
    expect(drain(heap)).toEqual([[0.5, 9, 1], [0.5, 9, 2], [1, 3, 0], [1, 3, 1], [1, 5, 0], [2, 0, 0]]);
  });

  it("grows past its capacity and matches a sorted reference on random input", () => {
    const rng = new Mulberry32(11);
    const heap = new MinHeap(1);
    const ref: [number, number, number][] = [];
    for (let i = 0; i < 5000; i++) {
      const e: [number, number, number] = [Math.floor(rng.random() * 50) / 7, Math.floor(rng.random() * 100), i % 3];
      heap.push(...e);
      ref.push(e);
    }
    expect(heap.capacity).toBeGreaterThanOrEqual(5000);
    ref.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    expect(drain(heap)).toEqual(ref);
  });

  it("keeps its capacity across clear()", () => {
    const heap = new MinHeap(4);
    for (let i = 0; i < 100; i++) heap.push(i, i);
    const cap = heap.capacity;
    heap.clear();
    expect(heap.size).toBe(0);
    expect(heap.capacity).toBe(cap);
    heap.push(3, 1);
    expect([heap.peekKey(), heap.peekNode()]).toEqual([3, 1]);
  });
});

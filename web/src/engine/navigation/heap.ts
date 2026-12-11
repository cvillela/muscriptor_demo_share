// Binary min-heap on parallel typed arrays, ordered lexicographically by (key, node, step). Plain searches
// push step 0, so they order by (key, node); exact length orders by (cost, node, step). Growable and
// reused across searches: clear() is O(1) and capacity is kept.

const INITIAL_CAPACITY = 1024;

function before(k1: number, n1: number, s1: number, k2: number, n2: number, s2: number): boolean {
  if (k1 !== k2) return k1 < k2;
  if (n1 !== n2) return n1 < n2;
  return s1 < s2;
}

export class MinHeap {
  private keys: Float64Array;
  private nodes: Int32Array;
  private steps: Int32Array;
  size = 0;

  constructor(capacity = INITIAL_CAPACITY) {
    const cap = Math.max(1, capacity);
    this.keys = new Float64Array(cap);
    this.nodes = new Int32Array(cap);
    this.steps = new Int32Array(cap);
  }

  get capacity(): number {
    return this.keys.length;
  }

  clear(): void {
    this.size = 0;
  }

  peekKey(): number {
    return this.keys[0] as number;
  }

  peekNode(): number {
    return this.nodes[0] as number;
  }

  peekStep(): number {
    return this.steps[0] as number;
  }

  push(key: number, node: number, step = 0): void {
    if (this.size === this.keys.length) this.grow();
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(key, node, step, this.keys[p] as number, this.nodes[p] as number, this.steps[p] as number)) break;
      this.place(i, this.keys[p] as number, this.nodes[p] as number, this.steps[p] as number);
      i = p;
    }
    this.place(i, key, node, step);
  }

  /** Removes the top entry (read it first with peekKey/peekNode/peekStep). */
  pop(): void {
    if (this.size === 0) return;
    const last = --this.size;
    if (last <= 0) return;
    const key = this.keys[last] as number;
    const node = this.nodes[last] as number;
    const step = this.steps[last] as number;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= last) break;
      if (c + 1 < last && this.slotBefore(c + 1, c)) c++;
      const ck = this.keys[c] as number;
      const cn = this.nodes[c] as number;
      const cs = this.steps[c] as number;
      if (!before(ck, cn, cs, key, node, step)) break;
      this.place(i, ck, cn, cs);
      i = c;
    }
    this.place(i, key, node, step);
  }

  private place(i: number, key: number, node: number, step: number): void {
    this.keys[i] = key;
    this.nodes[i] = node;
    this.steps[i] = step;
  }

  private slotBefore(a: number, b: number): boolean {
    const keys = this.keys;
    const nodes = this.nodes;
    const steps = this.steps;
    return before(keys[a] as number, nodes[a] as number, steps[a] as number,
      keys[b] as number, nodes[b] as number, steps[b] as number);
  }

  private grow(): void {
    const cap = this.keys.length * 2;
    const keys = new Float64Array(cap);
    const nodes = new Int32Array(cap);
    const steps = new Int32Array(cap);
    keys.set(this.keys);
    nodes.set(this.nodes);
    steps.set(this.steps);
    this.keys = keys;
    this.nodes = nodes;
    this.steps = steps;
  }
}

// Per-search scratch: g labels, parents and an epoch stamp per slot, so starting a new search costs O(1),
// not O(size). A slot is "labelled" when its stamp is this search's base or base + 1, and "closed" when it
// is base + 1. Slots are nodes for plain searches and (step * n + node) states for exact length.

const STAMP_LIMIT = 0xfffffff0;

export class SearchState {
  readonly size: number;
  readonly dist: Float64Array;
  readonly parent: Int32Array;
  readonly epoch: Uint32Array;
  private base = 2;

  constructor(size: number) {
    this.size = size;
    this.dist = new Float64Array(size);
    this.parent = new Int32Array(size);
    this.epoch = new Uint32Array(size);
  }

  /** Forgets every label in O(1) (an O(size) wipe once every ~2^31 searches). */
  reset(): void {
    this.base += 2;
    if (this.base >= STAMP_LIMIT) {
      this.epoch.fill(0);
      this.base = 2;
    }
  }

  labelled(i: number): boolean {
    return (this.epoch[i] as number) >= this.base;
  }

  closed(i: number): boolean {
    return this.epoch[i] === this.base + 1;
  }

  /** g label of slot i, +Infinity when unlabelled. */
  g(i: number): number {
    return (this.epoch[i] as number) >= this.base ? (this.dist[i] as number) : Infinity;
  }

  /** Labels slot i (it must not be closed). parent -1 = root. */
  set(i: number, g: number, parent: number): void {
    this.dist[i] = g;
    this.parent[i] = parent;
    this.epoch[i] = this.base;
  }

  close(i: number): void {
    this.epoch[i] = this.base + 1;
  }
}

/** Follows parents from `end` to the root; returns the chain root..end. */
export function walkBack(state: SearchState, end: number): number[] {
  const chain: number[] = [];
  for (let cur = end; cur !== -1; cur = state.parent[cur] as number) chain.push(cur);
  return chain.reverse();
}

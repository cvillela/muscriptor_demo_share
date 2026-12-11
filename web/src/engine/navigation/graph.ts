// The navigation graph as zero-copy typed-array views over the shipped files:
// offsets int32[n+1], indices int32[nnz], dcos float32[nnz], sigma float32[n], all little-endian.
// Rows are sorted by (dcos, index); the graph is symmetric. Read-only after construction.

export interface GraphBuffers {
  offsets: ArrayBuffer;
  indices: ArrayBuffer;
  dcos: ArrayBuffer;
  sigma: ArrayBuffer;
}

export interface RowSpan {
  start: number;
  end: number;
}

function assertLittleEndian(): void {
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new Error("graph files are little-endian; this platform is not");
  }
}

function validate(offsets: Int32Array, indices: Int32Array, n: number): void {
  if (offsets[0] !== 0 || offsets[n] !== indices.length) throw new Error("graph: offsets do not span indices");
  for (let u = 0; u < n; u++) {
    if ((offsets[u + 1] as number) < (offsets[u] as number)) throw new Error(`graph: offsets decrease at ${u}`);
  }
  for (let j = 0; j < indices.length; j++) {
    const v = indices[j] as number;
    if (v < 0 || v >= n) throw new Error(`graph: index ${v} out of range at ${j}`);
  }
}

export class Graph {
  readonly n: number;
  readonly nnz: number;
  readonly offsets: Int32Array;
  readonly indices: Int32Array;
  readonly dcos: Float32Array;
  readonly sigma: Float32Array;
  /** Longest row: sizes per-row scratch (walk candidates) once. */
  readonly maxDegree: number;

  constructor(buffers: GraphBuffers) {
    assertLittleEndian();
    this.offsets = new Int32Array(buffers.offsets);
    this.indices = new Int32Array(buffers.indices);
    this.dcos = new Float32Array(buffers.dcos);
    this.sigma = new Float32Array(buffers.sigma);
    this.n = this.sigma.length;
    this.nnz = this.indices.length;
    if (this.offsets.length !== this.n + 1) throw new Error("graph: offsets length is not n + 1");
    if (this.dcos.length !== this.nnz) throw new Error("graph: dcos and indices lengths differ");
    validate(this.offsets, this.indices, this.n);
    let maxDegree = 0;
    for (let u = 0; u < this.n; u++) {
      maxDegree = Math.max(maxDegree, (this.offsets[u + 1] as number) - (this.offsets[u] as number));
    }
    this.maxDegree = maxDegree;
  }

  rowStart(u: number): number {
    return this.offsets[u] as number;
  }

  rowEnd(u: number): number {
    return this.offsets[u + 1] as number;
  }

  /** Writes u's row bounds into `out` (caller-owned, reused) and returns it. */
  row(u: number, out: RowSpan): RowSpan {
    out.start = this.offsets[u] as number;
    out.end = this.offsets[u + 1] as number;
    return out;
  }
}

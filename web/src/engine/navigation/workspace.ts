// Everything a search needs besides its arguments: the graph, its per-edge cost table (step cap applied,
// built once) and the scratch reused across searches (two node states, two heaps and a BFS queue,
// allocated once per graph; exact-length scratch sized n × P and regrown only when a request needs more).
// One workspace serves one thread; searches are synchronous.
//
// Memory per graph: 8·nnz (cost table) + 2·16·n (states) + 4·n (queue) + heaps; exact length adds
// 16·n·P bytes for the largest P served (e.g. about 61 MB for n = 30,000 and P = 128).

import { edgeCostTable, STEP_CAP_DEFAULT } from "./cost";
import type { Graph } from "./graph";
import { MinHeap } from "./heap";
import { SearchState } from "./search-state";

export const MAX_EXPANSIONS = 200_000;

export interface PathResult {
  path: Int32Array;
  cost: number;
  capped: boolean;
}

export class Workspace {
  readonly graph: Graph;
  readonly stepCap: number | null;
  /** cost[j] for CSR entry j; +Infinity = rejected by the step cap. */
  readonly cost: Float64Array;
  readonly fwd: SearchState;
  readonly bwd: SearchState;
  readonly heapA = new MinHeap();
  readonly heapB = new MinHeap();
  readonly queue: Int32Array;
  /** Expansions of the last search that ran (diagnostics; not part of the golden contract). */
  lastExpansions = 0;
  private exactState: SearchState | null = null;

  constructor(graph: Graph, stepCap: number | null = STEP_CAP_DEFAULT) {
    this.graph = graph;
    this.stepCap = stepCap;
    this.cost = edgeCostTable(graph, stepCap);
    this.fwd = new SearchState(graph.n);
    this.bwd = new SearchState(graph.n);
    this.queue = new Int32Array(graph.n);
  }

  /** Scratch for at least n × points states, reset and ready. */
  exact(points: number): SearchState {
    const need = this.graph.n * points;
    if (this.exactState === null || this.exactState.size < need) {
      this.exactState = null; // let the old scratch go before allocating the new one
      this.exactState = new SearchState(need);
    }
    this.exactState.reset();
    return this.exactState;
  }
}

export function pathResult(path: readonly number[], cost: number, capped = false): PathResult {
  return { path: Int32Array.from(path), cost, capped };
}

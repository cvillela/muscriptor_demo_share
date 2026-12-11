// Filter change → a path from the current node into the new region, mirroring
// pipeline/navigation/transition.py: [current] at cost 0 if it is already inside, else the nearest node of
// the new mask, with unrestricted intermediate nodes.

import type { Mask } from "./mask";
import { nearest } from "./reach";
import { MAX_EXPANSIONS, type PathResult, pathResult, type Workspace } from "./workspace";

export function transition(ws: Workspace, current: number, target: Mask,
  maxExpansions = MAX_EXPANSIONS): PathResult | null {
  if (target[current] !== 0) {
    ws.lastExpansions = 0;
    return pathResult([current], 0.0);
  }
  return nearest(ws, current, (v) => target[v] !== 0, null, maxExpansions);
}

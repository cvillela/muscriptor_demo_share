// Which points a track may be re-voiced with. Whether a drum piece can swap with a melodic sound is an
// parameter, so the policy is passed in: "any" allows every point, "same-kind" only points of
// the track's own kind (drum or melodic).
import { maskAnd, type Mask } from "../navigation/mask";
import type { PointInfo } from "../audio/types";
import type { Assignment } from "./assignments";

export type Compatibility = "any" | "same-kind";

export function compatible(points: readonly PointInfo[], trackIsDrum: boolean, point: number,
  policy: Compatibility): boolean {
  const info = points[point];
  if (info === undefined) return false;
  return policy === "any" || info.isDrum === trackIsDrum;
}

function firstBad(points: readonly PointInfo[], isDrum: boolean, ids: ArrayLike<number>, count: number,
  policy: Compatibility): number {
  for (let i = 0; i < count; i++) if (!compatible(points, isDrum, ids[i] as number, policy)) return ids[i] as number;
  return -1;
}

/**
 * The first point of `a` a track of this kind may not play, or -1: the static point, every path node,
 * every random-note pool member, a walk's start node and delivered nodes. A walk's future nodes are only
 * as compatible as the `allowed` mask its session was opened with (build it with `allowedFor`).
 */
export function incompatiblePoint(points: readonly PointInfo[], trackIsDrum: boolean, a: Assignment,
  policy: Compatibility): number {
  if (policy === "any") return -1;
  switch (a.kind) {
    case "static":
      return firstBad(points, trackIsDrum, [a.point], 1, policy);
    case "path":
      return firstBad(points, trackIsDrum, a.nodes, a.nodes.length, policy);
    case "randomNote":
      return firstBad(points, trackIsDrum, a.pool, a.pool.length, policy);
    case "walk": {
      const bad = firstBad(points, trackIsDrum, [a.startNode], 1, policy);
      return bad >= 0 ? bad : firstBad(points, trackIsDrum, a.buffer.nodes, a.buffer.length, policy);
    }
  }
}

/** The points of one kind: 1 where `isDrum` matches. */
export function kindMask(points: readonly PointInfo[], isDrum: boolean): Mask {
  const out = new Uint8Array(points.length);
  for (let i = 0; i < points.length; i++) out[i] = points[i]!.isDrum === isDrum ? 1 : 0;
  return out;
}

/**
 * The mask a track's searches, walks and random pools use: `mask` narrowed to the track's kind under
 * "same-kind"; under "any", `mask` itself (null = every point).
 */
export function allowedFor(points: readonly PointInfo[], trackIsDrum: boolean, policy: Compatibility,
  mask: Mask | null = null): Mask | null {
  if (policy === "any") return mask;
  const kind = kindMask(points, trackIsDrum);
  return mask === null ? kind : maskAnd(mask, kind);
}

// The slice of the navigation engine's NavigationClient that re-voicing uses. NavigationClient satisfies it as is;
// tests pass a fake or an in-process adapter over the worker-free Navigator.
import type { CallOptions, ExactOptions, SearchOptions } from "../navigation/client";
import type { Mask } from "../navigation/mask";
import type { NavResults, WalkParams } from "../navigation/protocol";

export interface RevoicingNav {
  path(start: number, goal: number, opts?: SearchOptions): Promise<NavResults["path"]>;
  exactPath(start: number, goal: number, points: number, opts?: ExactOptions): Promise<NavResults["exactPath"]>;
  transition(current: number, target: Mask, opts?: CallOptions): Promise<NavResults["transition"]>;
  openWalk(params: WalkParams, opts?: CallOptions): Promise<number>;
  walkSteps(session: number, count: number, opts?: CallOptions): Promise<NavResults["walkSteps"]>;
  closeWalk(session: number): Promise<null>;
}

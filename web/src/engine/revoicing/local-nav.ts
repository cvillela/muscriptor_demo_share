// Test-only: RevoicingNav over the navigation engine's worker-free core (Navigator), answering in-process. Lets the
// integration test run the real searches and walks on the golden graph without a Worker.
import type { Graph } from "../navigation/graph";
import type { ExactOptions, SearchOptions } from "../navigation/client";
import type { Mask } from "../navigation/mask";
import { Navigator } from "../navigation/navigator";
import type { NavCall, NavResults, WalkParams } from "../navigation/protocol";
import type { RevoicingNav } from "./nav";

export class LocalNav implements RevoicingNav {
  private readonly nav = new Navigator();
  private nextSession = 1;

  constructor(graph: Graph, stepCap: number | null) {
    this.nav.call({
      type: "init", stepCap,
      buffers: {
        offsets: graph.offsets.slice().buffer, indices: graph.indices.slice().buffer,
        dcos: graph.dcos.slice().buffer, sigma: graph.sigma.slice().buffer,
      },
    });
  }

  path(start: number, goal: number, opts: SearchOptions = {}): Promise<NavResults["path"]> {
    return this.ask({ type: "path", start, goal, allowed: opts.allowed ?? null,
      ...(opts.maxExpansions === undefined ? {} : { maxExpansions: opts.maxExpansions }) });
  }

  exactPath(start: number, goal: number, points: number, opts: ExactOptions = {}): Promise<NavResults["exactPath"]> {
    return this.ask({ type: "exactPath", start, goal, points, allowed: opts.allowed ?? null,
      ...(opts.maxExpansions === undefined ? {} : { maxExpansions: opts.maxExpansions }),
      ...(opts.maxPoints === undefined ? {} : { maxPoints: opts.maxPoints }) });
  }

  transition(current: number, target: Mask): Promise<NavResults["transition"]> {
    return this.ask({ type: "transition", current, target });
  }

  async openWalk(params: WalkParams): Promise<number> {
    const session = this.nextSession++;
    await this.ask({ type: "walkOpen", session, params });
    return session;
  }

  walkSteps(session: number, count: number): Promise<NavResults["walkSteps"]> {
    return this.ask({ type: "walkSteps", session, count });
  }

  closeWalk(session: number): Promise<null> {
    return this.ask({ type: "walkClose", session });
  }

  private ask<T>(call: NavCall): Promise<T> {
    try {
      return Promise.resolve(this.nav.call(call) as T);
    } catch (err) {
      return Promise.reject(err);
    }
  }
}

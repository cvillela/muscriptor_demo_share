// One graph's navigation service: owns the Graph, its Workspace (cost table included) and the open walk
// sessions, validates each call (validate.ts) and answers it synchronously. The worker wraps it; tests can
// call it directly.

import { shortestPath } from "./bidir";
import { invalid } from "./errors";
import { exactPath } from "./exact-len";
import { Graph } from "./graph";
import type { NavCall, NavResults, WalkReply } from "./protocol";
import { geodesicBall } from "./reach";
import { transition } from "./transition";
import { validateCall } from "./validate";
import { Walker } from "./walk";
import { Workspace } from "./workspace";

export class Navigator {
  private ws: Workspace | null = null;
  private readonly walks = new Map<number, Walker>();

  call(msg: NavCall): NavResults[NavCall["type"]] {
    if (msg.type === "init") return this.init(msg);
    const ws = this.workspace();
    validateCall(msg, ws.graph.n);
    switch (msg.type) {
      case "path":
        return shortestPath(ws, msg.start, msg.goal, msg.allowed, msg.maxExpansions);
      case "exactPath":
        return exactPath(ws, msg.start, msg.goal, msg.points, msg.allowed, msg.maxExpansions, msg.maxPoints);
      case "transition":
        return transition(ws, msg.current, msg.target);
      case "ball":
        return geodesicBall(ws, msg.seeds, msg.maxCost, msg.count, msg.allowed);
      case "walkOpen":
        this.walks.set(msg.session, new Walker(ws, msg.params));
        return null;
      case "walkSteps":
        return this.walkSteps(msg.session, msg.count);
      case "walkClose":
        this.walks.delete(msg.session);
        return null;
    }
  }

  private init(msg: Extract<NavCall, { type: "init" }>): NavResults["init"] {
    let graph: Graph;
    try {
      graph = new Graph(msg.buffers);
    } catch (err) {
      throw invalid(err instanceof Error ? err.message : String(err));
    }
    this.ws = null; // release the previous graph's scratch first
    this.ws = new Workspace(graph, msg.stepCap);
    this.walks.clear();
    return { n: graph.n, nnz: graph.nnz };
  }

  private workspace(): Workspace {
    if (this.ws === null) throw invalid("navigation worker: no graph loaded (send init first)");
    return this.ws;
  }

  private walkSteps(session: number, count: number): WalkReply {
    const walker = this.walks.get(session);
    if (walker === undefined) throw invalid(`navigation worker: no walk session ${session}`);
    const nodes = new Int32Array(count);
    const kinds = new Uint8Array(count);
    const got = walker.take(count, nodes, kinds);
    if (got === count) return { nodes, kinds, ended: walker.done };
    return { nodes: nodes.slice(0, got), kinds: kinds.slice(0, got), ended: walker.done };
  }
}

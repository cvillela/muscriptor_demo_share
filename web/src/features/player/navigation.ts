// the navigation engine's navigation worker over the shipped sounds' graph, started once on first use (Walk, A to B).
import { loadGraph } from "../../data/graph";
import { NAV_GRAPH_URL } from "../../data/base-url";
import { NavigationClient } from "../../engine/navigation/client";
import type { NavPort } from "../../engine/navigation/protocol";

let client: Promise<NavigationClient> | null = null;

export function navigation(): Promise<NavigationClient> {
  client ??= (async () => {
    const worker = new Worker(new URL("../../engine/navigation/worker.ts", import.meta.url), { type: "module" });
    const c = new NavigationClient(worker as unknown as NavPort);
    const g = await loadGraph(NAV_GRAPH_URL);
    await c.init(g.buffers);
    return c;
  })().catch((e: unknown) => { client = null; throw e; });
  return client;
}

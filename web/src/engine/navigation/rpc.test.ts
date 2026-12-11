// The worker RPC over Node's MessageChannel (vitest has no Web Worker): results match direct calls,
// errors reject, cancelled requests reject at once and their late results are dropped by id.

import { afterEach, describe, expect, it } from "vitest";
import { shortestPath } from "./bidir";
import { NavigationClient } from "./client";
import { exactPath } from "./exact-len";
import { loadGraph } from "./golden-fixture";
import { maskOnly } from "./mask";
import { geodesicBall } from "./reach";
import { transition } from "./transition";
import { Walker } from "./walk";
import { serve } from "./worker";
import { Workspace } from "./workspace";

const ports: MessagePort[] = [];
const local = new Workspace(loadGraph("graph"));

async function connect(): Promise<NavigationClient> {
  const channel = new MessageChannel();
  ports.push(channel.port1, channel.port2);
  serve(channel.port2);
  const client = new NavigationClient(channel.port1);
  const g = loadGraph("graph");
  const info = await client.init({
    offsets: g.offsets.buffer as ArrayBuffer, indices: g.indices.buffer as ArrayBuffer,
    dcos: g.dcos.buffer as ArrayBuffer, sigma: g.sigma.buffer as ArrayBuffer,
  });
  expect(info).toEqual({ n: local.graph.n, nnz: local.graph.nnz });
  expect(g.offsets.buffer.byteLength).toBe(0); // transferred, not copied
  return client;
}

afterEach(() => {
  for (const p of ports.splice(0)) p.close();
});

describe("navigation RPC", () => {
  it("answers path, exactPath, transition and ball like direct calls", async () => {
    const client = await connect();
    const allowed = maskOnly(local.graph.n, Array.from({ length: 200 }, (_, i) => i));
    expect(await client.path(5, 100, { allowed })).toEqual(shortestPath(local, 5, 100, allowed));
    expect(await client.path(0, 600)).toBeNull();
    expect(await client.exactPath(0, 50, 5)).toEqual(exactPath(local, 0, 50, 5));
    const target = maskOnly(local.graph.n, [300, 301]);
    expect(await client.transition(3, target)).toEqual(transition(local, 3, target));
    expect(await client.ball([0, 300], 2.0, null)).toEqual(geodesicBall(local, [0, 300], 2.0, null));
  });

  it("keeps walk sessions stateful across walkSteps calls", async () => {
    const client = await connect();
    const params = { start: 545, temperature: 0.05, memory: 8, seed: 3 };
    const session = await client.openWalk(params);
    const a = await client.walkSteps(session, 20);
    const b = await client.walkSteps(session, 30);
    const walker = new Walker(local, params);
    const nodes = new Int32Array(50);
    const kinds = new Uint8Array(50);
    walker.take(50, nodes, kinds);
    expect([...a.nodes, ...b.nodes]).toEqual(Array.from(nodes));
    expect([...a.kinds, ...b.kinds]).toEqual(Array.from(kinds));
    expect(b.ended).toBe(false);
    await client.closeWalk(session);
    await expect(client.walkSteps(session, 1)).rejects.toThrow(/no walk session/);
  });

});

describe("navigation RPC: request validation and errors", () => {
  it("rejects errors from the worker with their codes", async () => {
    const client = await connect();
    const n = local.graph.n;
    const bad = { code: "invalid-request", name: "NavError" };
    await expect(client.exactPath(0, 5, 1)).rejects.toMatchObject(bad);
    await expect(client.exactPath(0, 5, 200)).rejects.toMatchObject({ code: "too-many-points" });
    await expect(client.exactPath(0, 5, 20, { maxPoints: 16 })).rejects.toMatchObject({ code: "too-many-points" });
    await expect(client.path(0, n)).rejects.toMatchObject(bad);
    await expect(client.path(-1, 3)).rejects.toMatchObject(bad);
    await expect(client.path(0.5, 3)).rejects.toMatchObject(bad);
    await expect(client.path(0, 3, { allowed: new Uint8Array(n - 1) })).rejects.toThrow(/length/);
    await expect(client.transition(3, new Uint8Array(10))).rejects.toThrow(/length/);
    await expect(client.ball([0, n + 5], 1, null)).rejects.toMatchObject(bad);
    await expect(client.ball([0], null, null)).rejects.toMatchObject(bad);
    await expect(client.openWalk({ start: n })).rejects.toMatchObject(bad);
    await expect(client.openWalk({ start: 0, temperature: -1 })).rejects.toMatchObject(bad);
    expect(await client.path(0, 1)).not.toBeNull(); // still serving
  });

  it("rejects a cancelled request at once and drops its late result", async () => {
    const client = await connect();
    const ctrl = new AbortController();
    const cancelled = client.path(0, 300, { signal: ctrl.signal });
    ctrl.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(client.path(0, 1, { signal: ctrl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(await client.path(0, 300)).toEqual(shortestPath(local, 0, 300));
  });
});

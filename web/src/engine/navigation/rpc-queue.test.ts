// RPC edge cases driven by hand over fake ports: one request per task (cancels land between requests),
// late results dropped by id, and worker failure / dispose rejecting every pending call.

import { describe, expect, it } from "vitest";
import { NavigationClient } from "./client";
import type { NavMessageEvent, NavPort } from "./protocol";
import { NavServer } from "./worker";

interface FakePort extends NavPort {
  sent: unknown[];
  terminated: number;
}

function fakePort(): FakePort {
  const port: FakePort = {
    sent: [],
    terminated: 0,
    onmessage: null,
    postMessage: (m) => void port.sent.push(m),
    terminate: () => void port.terminated++,
  };
  return port;
}

function deliver(port: NavPort, data: unknown): void {
  port.onmessage?.({ data } as NavMessageEvent);
}

const req = (id: number) => ({ type: "path", id, start: 0, goal: 1, allowed: null });

describe("NavServer: one request per task", () => {
  it("lets a cancel that arrives mid-queue remove the request behind the running one", () => {
    const port = fakePort();
    const tasks: (() => void)[] = [];
    const server = new NavServer(port, (t) => void tasks.push(t));
    server.receive(req(1));
    server.receive(req(2));
    server.receive(req(3));
    expect(tasks).toHaveLength(1); // one task at a time
    tasks.shift()?.(); // runs request 1 only, then yields
    expect(port.sent.map((m) => (m as { id: number }).id)).toEqual([1]);
    expect(server.pending).toBe(2);
    server.receive({ type: "cancel", id: 9, target: 2 }); // lands between requests
    while (tasks.length > 0) tasks.shift()?.();
    expect(port.sent.map((m) => (m as { id: number }).id)).toEqual([1, 3]);
    expect(port.sent[0]).toMatchObject({ ok: false, code: "invalid-request" }); // no graph loaded
  });
});

describe("NavigationClient: stale results", () => {
  it("drops a result that arrives after its request was cancelled, and keeps serving", async () => {
    const port = fakePort();
    const client = new NavigationClient(port);
    const ctrl = new AbortController();
    const first = client.path(0, 9, { signal: ctrl.signal });
    const firstId = (port.sent[0] as { id: number }).id;
    ctrl.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError", code: "cancelled" });
    expect(port.sent[1]).toMatchObject({ type: "cancel", target: firstId });
    const late = { path: new Int32Array([0, 9]), cost: 1, capped: false };
    deliver(port, { id: firstId, ok: true, result: late }); // the search had already run: dropped
    deliver(port, { id: 999, ok: true, result: late }); // unknown id: dropped
    const second = client.path(0, 5);
    const secondId = (port.sent[2] as { id: number }).id;
    const answer = { path: new Int32Array([0, 5]), cost: 2, capped: false };
    deliver(port, { id: secondId, ok: true, result: answer });
    await expect(second).resolves.toBe(answer);
  });
});

describe("NavigationClient: worker failure", () => {
  it("rejects every pending call when the worker errors, then stays disposed", async () => {
    const port = fakePort();
    const client = new NavigationClient(port);
    const a = client.path(0, 1);
    const b = client.exactPath(0, 1, 8);
    port.onerror?.({ message: "out of memory" });
    await expect(a).rejects.toMatchObject({ code: "worker-failed", message: expect.stringMatching(/out of memory/) });
    await expect(b).rejects.toMatchObject({ code: "worker-failed" });
    expect(client.disposed).toBe(true);
    expect(port.onmessage).toBeNull();
    await expect(client.path(0, 1)).rejects.toMatchObject({ code: "worker-failed" });
  });

  it("rejects pending calls on messageerror", async () => {
    const port = fakePort();
    const client = new NavigationClient(port);
    const a = client.ball([0], 1, null);
    port.onmessageerror?.({});
    await expect(a).rejects.toMatchObject({ code: "worker-failed" });
  });

  it("dispose() rejects pending calls and terminates the worker", async () => {
    const port = fakePort();
    const client = new NavigationClient(port);
    const a = client.path(0, 1);
    client.dispose();
    await expect(a).rejects.toMatchObject({ code: "disposed" });
    expect(port.terminated).toBe(1);
    await expect(client.transition(0, new Uint8Array(1))).rejects.toMatchObject({ code: "disposed" });
  });
});

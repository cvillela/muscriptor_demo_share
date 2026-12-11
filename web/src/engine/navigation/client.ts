// Promise-based client for the navigation worker (worker.ts) over any NavPort: a Worker in the browser, a
// MessagePort in tests. The graph is transferred once (init). Every call can take an AbortSignal: aborting
// rejects the promise at once (NavError "cancelled", name AbortError), tells the worker to skip the request
// if it has not started, and drops the late result, if any, by request id. Errors arrive as NavError with
// the worker's code. If the worker errors or dies (port onerror/onmessageerror, or fail()), every pending
// call is rejected with "worker-failed" and the client is disposed: create a new worker and client.

import { STEP_CAP_DEFAULT } from "./cost";
import { NavError } from "./errors";
import type { GraphBuffers } from "./graph";
import type { Mask } from "./mask";
import type { NavCall, NavPort, NavResponse, NavResults, WalkParams } from "./protocol";

export interface CallOptions {
  signal?: AbortSignal;
}

export interface SearchOptions extends CallOptions {
  allowed?: Mask | null;
  maxExpansions?: number;
}

export interface ExactOptions extends SearchOptions {
  /** Above it the worker rejects with "too-many-points" (default 128; scratch is 16·N·P bytes). */
  maxPoints?: number;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

function optional<K extends string>(key: K, value: number | undefined): { [P in K]?: number } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: number };
}

export class NavigationClient {
  private nextId = 1;
  private nextSession = 1;
  private readonly pending = new Map<number, Pending>();
  private closed: NavError | null = null;

  constructor(private readonly port: NavPort) {
    port.onmessage = (event) => this.receive(event.data as NavResponse);
    const onFailure = (event: unknown): void => this.fail(event);
    port.onerror = onFailure;
    port.onmessageerror = onFailure;
  }

  get disposed(): boolean {
    return this.closed !== null;
  }

  /** Transfers the graph buffers to the worker (they are detached on this side). */
  init(buffers: GraphBuffers, stepCap: number | null = STEP_CAP_DEFAULT): Promise<NavResults["init"]> {
    const transfer = [buffers.offsets, buffers.indices, buffers.dcos, buffers.sigma];
    return this.request<"init">({ type: "init", buffers, stepCap }, {}, transfer);
  }

  path(start: number, goal: number, opts: SearchOptions = {}): Promise<NavResults["path"]> {
    const call: NavCall = { type: "path", start, goal, allowed: opts.allowed ?? null,
      ...optional("maxExpansions", opts.maxExpansions) };
    return this.request<"path">(call, opts);
  }

  exactPath(start: number, goal: number, points: number, opts: ExactOptions = {}): Promise<NavResults["exactPath"]> {
    const call: NavCall = { type: "exactPath", start, goal, points, allowed: opts.allowed ?? null,
      ...optional("maxExpansions", opts.maxExpansions), ...optional("maxPoints", opts.maxPoints) };
    return this.request<"exactPath">(call, opts);
  }

  transition(current: number, target: Mask, opts: CallOptions = {}): Promise<NavResults["transition"]> {
    return this.request<"transition">({ type: "transition", current, target }, opts);
  }

  ball(seeds: number[], maxCost: number | null, count: number | null,
    opts: SearchOptions = {}): Promise<NavResults["ball"]> {
    return this.request<"ball">({ type: "ball", seeds, maxCost, count, allowed: opts.allowed ?? null }, opts);
  }

  /** Opens a stateful walk session; resolves to its id. */
  async openWalk(params: WalkParams, opts: CallOptions = {}): Promise<number> {
    const session = this.nextSession++;
    await this.request<"walkOpen">({ type: "walkOpen", session, params }, opts);
    return session;
  }

  walkSteps(session: number, count: number, opts: CallOptions = {}): Promise<NavResults["walkSteps"]> {
    return this.request<"walkSteps">({ type: "walkSteps", session, count }, opts);
  }

  closeWalk(session: number): Promise<null> {
    return this.request<"walkClose">({ type: "walkClose", session }, {});
  }

  /** The worker failed: reject every pending call with "worker-failed" and dispose. */
  fail(reason?: unknown): void {
    const detail = (reason as { message?: unknown } | undefined)?.message;
    this.close(new NavError("worker-failed", `navigation worker failed${detail ? `: ${String(detail)}` : ""}`));
  }

  /** Rejects every pending call with "disposed", detaches from the port and terminates it if it can. */
  dispose(): void {
    this.close(new NavError("disposed", "navigation client disposed"));
    this.port.terminate?.();
  }

  private close(error: NavError): void {
    if (this.closed !== null) return;
    this.closed = error;
    this.port.onmessage = null;
    this.port.onerror = null;
    this.port.onmessageerror = null;
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) entry.reject(error);
  }

  private request<T extends NavCall["type"]>(call: NavCall, opts: CallOptions,
    transfer: ArrayBuffer[] = []): Promise<NavResults[T]> {
    if (this.closed !== null) return Promise.reject(this.closed);
    const signal = opts.signal;
    if (signal?.aborted) return Promise.reject(new NavError("cancelled", "navigation request cancelled"));
    const id = this.nextId++;
    return new Promise<NavResults[T]>((resolve, reject) => {
      const onAbort = (): void => {
        if (!this.pending.delete(id)) return;
        this.port.postMessage({ type: "cancel", id: this.nextId++, target: id }, []);
        reject(new NavError("cancelled", "navigation request cancelled"));
      };
      const done = (): void => signal?.removeEventListener("abort", onAbort);
      this.pending.set(id, {
        resolve: (value) => (done(), resolve(value as NavResults[T])),
        reject: (reason) => (done(), reject(reason)),
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      this.port.postMessage({ ...call, id }, transfer);
    });
  }

  private receive(msg: NavResponse): void {
    const entry = this.pending.get(msg.id);
    if (entry === undefined) return; // cancelled or stale: dropped by id
    this.pending.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new NavError(msg.code, msg.error));
  }
}

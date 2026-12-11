// The navigation Web Worker. serve(port) answers protocol requests on any NavPort. Requests are queued and
// run ONE PER TASK: after each request the server yields (a new macrotask) before the next, so a cancel
// that arrives while a request runs is processed before the requests queued behind it, and removes its
// target if that has not started. A running search finishes (it is synchronous); the client drops its
// stale result by id. Loaded as a worker, this module serves its own global scope.

import { NavError } from "./errors";
import { Navigator } from "./navigator";
import { type CancelRequest, type NavPort, type NavRequest, type NavResponse, resultTransfer } from "./protocol";

/** Runs `task` on a later macrotask (setTimeout by default; injectable for tests). */
export type Schedule = (task: () => void) => void;

const nextTask: Schedule = (task) => {
  setTimeout(task, 0);
};

export class NavServer {
  private readonly navigator = new Navigator();
  private readonly queue: NavRequest[] = [];
  private scheduled = false;

  constructor(private readonly port: NavPort, private readonly schedule: Schedule = nextTask) {}

  receive(data: unknown): void {
    const msg = data as NavRequest | CancelRequest;
    if (msg.type === "cancel") {
      const i = this.queue.findIndex((r) => r.id === msg.target);
      if (i >= 0) this.queue.splice(i, 1);
      return;
    }
    this.queue.push(msg);
    this.wake();
  }

  /** Runs the oldest queued request, then yields before the next one. */
  step(): void {
    this.scheduled = false;
    const req = this.queue.shift();
    if (req !== undefined) this.run(req);
    this.wake();
  }

  get pending(): number {
    return this.queue.length;
  }

  private wake(): void {
    if (this.scheduled || this.queue.length === 0) return;
    this.scheduled = true;
    this.schedule(() => this.step());
  }

  private run(req: NavRequest): void {
    let reply: NavResponse;
    try {
      reply = { id: req.id, ok: true, result: this.navigator.call(req) };
    } catch (err) {
      const code = err instanceof NavError ? err.code : "search-error";
      reply = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err), code };
    }
    this.port.postMessage(reply, reply.ok ? resultTransfer(reply.result) : []);
  }
}

export function serve(port: NavPort, schedule?: Schedule): NavServer {
  const server = new NavServer(port, schedule);
  port.onmessage = (event) => server.receive(event.data);
  return server;
}

const scope = globalThis as unknown as { self?: NavPort };
if ("WorkerGlobalScope" in globalThis && scope.self !== undefined) serve(scope.self);

// The navigation worker's message types. Requests carry a client-chosen id; every response echoes it, so a
// stale or cancelled response is dropped by id. `NavPort` is the narrow slice of a Worker, a worker's
// `self` or a MessagePort that the RPC uses, so neither the DOM nor the WebWorker lib is needed.

import type { NavErrorCode } from "./errors";
import type { GraphBuffers } from "./graph";
import type { Mask } from "./mask";

export interface NavMessageEvent {
  data: unknown;
}

// A method-derived type is checked bivariantly, so a DOM Worker or MessagePort (whose handler takes the
// richer MessageEvent) is assignable to NavPort without a cast.
type MessageHandler = { handle(event: NavMessageEvent): void }["handle"];
type ErrorHandler = { handle(event: unknown): void }["handle"];

/** onerror/onmessageerror/terminate exist on a DOM Worker; the client uses them when present. */
export interface NavPort {
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  onmessage: MessageHandler | null;
  onerror?: ErrorHandler | null;
  onmessageerror?: ErrorHandler | null;
  terminate?(): void;
}

export interface WalkParams {
  start: number;
  allowed?: Mask | null;
  kWalk?: number;
  memory?: number;
  temperature?: number;
  seed?: number;
}

export type NavCall =
  | { type: "init"; buffers: GraphBuffers; stepCap: number | null }
  | { type: "path"; start: number; goal: number; allowed: Mask | null; maxExpansions?: number }
  | {
    type: "exactPath"; start: number; goal: number; points: number; allowed: Mask | null;
    maxExpansions?: number; maxPoints?: number;
  }
  | { type: "transition"; current: number; target: Mask }
  | { type: "ball"; seeds: number[]; maxCost: number | null; count: number | null; allowed: Mask | null }
  | { type: "walkOpen"; session: number; params: WalkParams }
  | { type: "walkSteps"; session: number; count: number }
  | { type: "walkClose"; session: number };

export type NavRequest = NavCall & { id: number };
export interface CancelRequest { type: "cancel"; id: number; target: number }

export interface PathReply { path: Int32Array; cost: number; capped: boolean }
export interface BallReply { nodes: Int32Array; costs: Float64Array }
/** kinds: 0 start, 1 walk, 2 escape, 3 stuck (WalkKind); `ended` once the walk is stuck. */
export interface WalkReply { nodes: Int32Array; kinds: Uint8Array; ended: boolean }

export interface NavResults {
  init: { n: number; nnz: number };
  path: PathReply | null;
  exactPath: PathReply | null;
  transition: PathReply | null;
  ball: BallReply;
  walkOpen: null;
  walkSteps: WalkReply;
  walkClose: null;
}

export type NavResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string; code: NavErrorCode };

/** The ArrayBuffers of a result, to transfer instead of copy. */
export function resultTransfer(result: unknown): ArrayBuffer[] {
  if (result === null || typeof result !== "object") return [];
  const out: ArrayBuffer[] = [];
  for (const value of Object.values(result)) {
    if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) out.push(value.buffer);
  }
  return out;
}

// Typed navigation errors. The code survives the worker boundary (it travels in the error response), so
// callers can branch on it: e.g. re-voicing falls back to its resampled path on "too-many-points".

export type NavErrorCode =
  | "invalid-request" // bad node id, mask length or parameter (the reference raises ValueError)
  | "too-many-points" // exact length above maxPoints (scratch is 16·N·P bytes)
  | "search-error" // anything else thrown while serving a request
  | "worker-failed" // the worker errored or died; pending calls are rejected, the client is disposed
  | "disposed" // the client was disposed; create a new worker and client
  | "cancelled"; // aborted through an AbortSignal (name "AbortError")

export class NavError extends Error {
  readonly code: NavErrorCode;

  constructor(code: NavErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = code === "cancelled" ? "AbortError" : "NavError";
  }
}

export function invalid(message: string): NavError {
  return new NavError("invalid-request", message);
}

// Request validation at the worker boundary (the reference raises ValueError on a mask of the wrong length;
// typed arrays would instead read `undefined` past the end and treat it as allowed). Node ids must be
// integers in [0, n), masks Uint8Arrays of length n, counts non-negative integers. O(1) per field except
// ball seeds; nothing here touches the search hot paths.

import { invalid } from "./errors";
import type { NavCall, WalkParams } from "./protocol";

function node(v: unknown, n: number, what: string): void {
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= n) {
    throw invalid(`${what} must be a node id in [0, ${n}), got ${String(v)}`);
  }
}

function mask(m: unknown, n: number, what: string, optional: boolean): void {
  if ((m === null || m === undefined) && optional) return;
  if (!(m instanceof Uint8Array)) throw invalid(`${what} must be a Uint8Array mask${optional ? " or null" : ""}`);
  if (m.length !== n) throw invalid(`${what} has length ${m.length}, graph has ${n} nodes`);
}

function count(v: unknown, what: string, optional: boolean, min = 0): void {
  if ((v === null || v === undefined) && optional) return;
  if (!Number.isInteger(v) || (v as number) < min) throw invalid(`${what} must be an integer >= ${min}`);
}

function number(v: unknown, what: string, optional: boolean): void {
  if ((v === null || v === undefined) && optional) return;
  if (typeof v !== "number" || Number.isNaN(v)) throw invalid(`${what} must be a number`);
}

function walkParams(p: WalkParams, n: number): void {
  node(p.start, n, "walk start");
  mask(p.allowed, n, "allowed", true);
  count(p.kWalk, "kWalk", true);
  count(p.memory, "memory", true);
  number(p.temperature, "temperature", true);
  count(p.seed, "seed", true, Number.MIN_SAFE_INTEGER);
}

/** Throws a NavError("invalid-request") if `msg` is malformed for a graph of n nodes. */
export function validateCall(msg: NavCall, n: number): void {
  switch (msg.type) {
    case "init":
      return;
    case "path":
    case "exactPath":
      node(msg.start, n, "start");
      node(msg.goal, n, "goal");
      mask(msg.allowed, n, "allowed", true);
      count(msg.maxExpansions, "maxExpansions", true, 1);
      if (msg.type === "exactPath") count(msg.maxPoints, "maxPoints", true, 2);
      return;
    case "transition":
      node(msg.current, n, "current");
      mask(msg.target, n, "target", false);
      return;
    case "ball":
      if (!Array.isArray(msg.seeds)) throw invalid("seeds must be an array of node ids");
      for (const s of msg.seeds) node(s, n, "seed");
      count(msg.count, "count", true);
      number(msg.maxCost, "maxCost", true);
      mask(msg.allowed, n, "allowed", true);
      return;
    case "walkOpen":
      return walkParams(msg.params, n);
    case "walkSteps":
      return count(msg.count, "count", false);
    case "walkClose":
      return;
  }
}

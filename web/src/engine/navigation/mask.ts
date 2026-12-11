// Node masks: a Uint8Array of length n, 1 = allowed. `null` stands for "every node allowed" in searches.
// The binary helpers write into `out` when it is given (no allocation) and return it.

export type Mask = Uint8Array;

export function maskAll(n: number): Mask {
  return new Uint8Array(n).fill(1);
}

export function maskOnly(n: number, ids: Iterable<number>): Mask {
  const out = new Uint8Array(n);
  for (const v of ids) out[v] = 1;
  return out;
}

export function maskExcept(n: number, ids: Iterable<number>): Mask {
  const out = maskAll(n);
  for (const v of ids) out[v] = 0;
  return out;
}

function target(a: Mask, out: Mask | undefined): Mask {
  return out ?? new Uint8Array(a.length);
}

export function maskAnd(a: Mask, b: Mask, out?: Mask): Mask {
  const o = target(a, out);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] as number) !== 0 && (b[i] as number) !== 0 ? 1 : 0;
  return o;
}

export function maskOr(a: Mask, b: Mask, out?: Mask): Mask {
  const o = target(a, out);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] as number) !== 0 || (b[i] as number) !== 0 ? 1 : 0;
  return o;
}

export function maskNot(a: Mask, out?: Mask): Mask {
  const o = target(a, out);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] as number) !== 0 ? 0 : 1;
  return o;
}

export function maskCount(a: Mask): number {
  let c = 0;
  for (let i = 0; i < a.length; i++) if ((a[i] as number) !== 0) c++;
  return c;
}

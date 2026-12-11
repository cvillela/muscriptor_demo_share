// Zero-copy typed-array views over the contract's raw binary files: no header,
// little-endian, C order. The byte length must be exactly prod(shape) x itemsize.
import { ContractError } from "./contract-error";

export type Dtype = "uint8" | "uint16" | "uint32" | "int32" | "float32";

export type TypedColumn = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array;

interface DtypeInfo {
  readonly bytes: number;
  readonly view: (buf: ArrayBuffer) => TypedColumn;
}

const DTYPES: Record<Dtype, DtypeInfo> = {
  uint8: { bytes: 1, view: (b) => new Uint8Array(b) },
  uint16: { bytes: 2, view: (b) => new Uint16Array(b) },
  uint32: { bytes: 4, view: (b) => new Uint32Array(b) },
  int32: { bytes: 4, view: (b) => new Int32Array(b) },
  float32: { bytes: 4, view: (b) => new Float32Array(b) },
};

export function assertLittleEndian(): void {
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new Error("contract files are little-endian; this platform is not");
  }
}

export function isDtype(value: string): value is Dtype {
  return Object.hasOwn(DTYPES, value);
}

export function itemSize(dtype: Dtype): number {
  return DTYPES[dtype].bytes;
}

/**
 * Wraps `buf` in the typed array of `dtype` without copying, after checking that it holds exactly
 * `count` items. `label` names the file in the error.
 */
export function typedView(buf: ArrayBuffer, dtype: Dtype, count: number, label: string): TypedColumn {
  assertLittleEndian();
  const info = DTYPES[dtype];
  const expected = count * info.bytes;
  if (buf.byteLength !== expected) {
    throw new ContractError(
      `${label}: expected ${count} ${dtype} values = ${expected} bytes, got ${buf.byteLength} bytes`,
    );
  }
  return info.view(buf);
}

/** typedView for a column whose dtype the caller requires (named columns, maps, graph files). */
export function typedViewOf<D extends Dtype>(buf: ArrayBuffer, dtype: D, count: number, label: string): ViewOf<D> {
  return typedView(buf, dtype, count, label) as ViewOf<D>;
}

export type ViewOf<D extends Dtype> = D extends "uint8" ? Uint8Array
  : D extends "uint16" ? Uint16Array
  : D extends "uint32" ? Uint32Array
  : D extends "int32" ? Int32Array
  : Float32Array;

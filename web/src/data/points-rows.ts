// Per-row rules of the points table.
// One pass over typed arrays; nothing is allocated per row.
import { ContractError } from "./contract-error";
import type { PointStrings } from "./points-strings";

/** 255 = unknown / none in the uint8 pitch columns. */
export const UNKNOWN_U8 = 255;
/** The dataset group id of drum pieces. */
export const DRUM_GROUP = 36;

export interface PointColumnArrays {
  readonly groupId: Uint8Array;
  readonly isDrum: Uint8Array;
  readonly homePitch: Uint8Array;
  readonly rangeLow: Uint8Array;
  readonly rangeHigh: Uint8Array;
  readonly drumNote: Uint8Array;
  readonly instrument: Uint16Array;
}

function rowError(i: number, message: string): ContractError {
  return new ContractError(`points row ${i}: ${message}`);
}

function isPitch(v: number): boolean {
  return v <= 127 || v === UNKNOWN_U8;
}

function checkKind(c: PointColumnArrays, i: number): void {
  const drum = c.isDrum[i] as number;
  if (drum > 1) throw rowError(i, `is_drum is ${drum}, expected 0 or 1`);
  if ((drum === 1) !== (c.groupId[i] === DRUM_GROUP)) throw rowError(i, "is_drum must be 1 exactly when group_id is 36");
  const note = c.drumNote[i] as number;
  if (drum === 0) {
    if (note !== UNKNOWN_U8) throw rowError(i, `melodic row has drum_note ${note}, expected 255`);
    return;
  }
  if (note > 127) throw rowError(i, `drum row has drum_note ${note}`);
  if (c.homePitch[i] !== note || c.rangeLow[i] !== note || c.rangeHigh[i] !== note) {
    throw rowError(i, "a drum row's home_pitch, range_low and range_high must be its drum_note");
  }
}

function checkPitches(c: PointColumnArrays, i: number): void {
  const low = c.rangeLow[i] as number;
  const high = c.rangeHigh[i] as number;
  if (!isPitch(c.homePitch[i] as number) || !isPitch(low) || !isPitch(high)) {
    throw rowError(i, "pitch columns must be 0-127 or 255 (unknown)");
  }
  if (low !== UNKNOWN_U8 && high !== UNKNOWN_U8 && low > high) throw rowError(i, `range_low ${low} > range_high ${high}`);
}

/** Throws a ContractError on the first row that breaks a rule. */
export function checkPointRows(c: PointColumnArrays, strings: PointStrings): void {
  const listed = new Uint8Array(256);
  for (const g of strings.groups) listed[g.id] = 1;
  const nInstruments = strings.instruments.length;
  for (let i = 0; i < c.groupId.length; i++) {
    if (listed[c.groupId[i] as number] !== 1) throw rowError(i, `group_id ${c.groupId[i]} is not in strings.groups`);
    if ((c.instrument[i] as number) >= nInstruments) {
      throw rowError(i, `instrument ${c.instrument[i]} is outside strings.instruments`);
    }
    checkKind(c, i);
    checkPitches(c, i);
  }
}

// the audio engine's `readonly PointInfo[]` over the points columns: one plain frozen object per point, built once
// at load time (about 30K small objects; no Proxy, no getters).
import type { PointInfo } from "../engine/audio/types";
import type { PointColumnArrays } from "./points-rows";

/** A read-only array of n PointInfo, one object per point; `infos[i] === infos[i]`. Writes throw. */
export function pointInfos(columns: PointColumnArrays): readonly PointInfo[] {
  const n = columns.isDrum.length;
  const out: PointInfo[] = new Array<PointInfo>(n);
  for (let i = 0; i < n; i++) {
    out[i] = Object.freeze({
      isDrum: columns.isDrum[i] === 1,
      rangeLow: columns.rangeLow[i] as number,
      rangeHigh: columns.rangeHigh[i] as number,
      homePitch: columns.homePitch[i] as number,
    });
  }
  return Object.freeze(out);
}

import { describe, expect, it } from "vitest";
import { SearchState, walkBack } from "./search-state";

describe("SearchState", () => {
  it("labels, closes and forgets everything on reset", () => {
    const st = new SearchState(5);
    st.reset();
    expect(st.labelled(2)).toBe(false);
    expect(st.g(2)).toBe(Infinity);
    st.set(2, 1.5, -1);
    st.set(3, 2.5, 2);
    st.close(2);
    expect([st.labelled(2), st.closed(2), st.g(2)]).toEqual([true, true, 1.5]);
    expect([st.labelled(3), st.closed(3), st.g(3)]).toEqual([true, false, 2.5]);
    expect(walkBack(st, 3)).toEqual([2, 3]);
    st.reset();
    for (let i = 0; i < 5; i++) expect(st.labelled(i) || st.closed(i)).toBe(false);
  });

  it("is unlabelled before the first reset", () => {
    const st = new SearchState(3);
    expect(st.labelled(0)).toBe(false);
    expect(st.closed(0)).toBe(false);
  });

  it("stays correct across many resets", () => {
    const st = new SearchState(2);
    for (let i = 0; i < 10_000; i++) {
      st.reset();
      expect(st.labelled(i % 2)).toBe(false);
      st.set(i % 2, i, -1);
      st.close(i % 2);
    }
  });
});

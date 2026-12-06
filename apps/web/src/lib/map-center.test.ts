import { describe, expect, it } from "vitest";
import { mapCenter } from "./map-center";

describe("mapCenter", () => {
  it("uses the first real coordinate and ignores empty points", () => {
    expect(mapCenter([null, { lat: Number.NaN, lng: 3 }, { lat: 6.6, lng: 3.35 }])).toEqual([6.6, 3.35]);
  });

  it("returns the fallback only when nothing has been plotted", () => {
    expect(mapCenter([], [6.5, 3.3])).toEqual([6.5, 3.3]);
    expect(mapCenter([undefined])).toBeNull();
  });
});

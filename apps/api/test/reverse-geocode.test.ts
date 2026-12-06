import { describe, expect, it } from "vitest";
import { addressFromGeoapify } from "../src/modules/geolocation/reverse-geocode.js";
import { routeFromGeoapify } from "../src/modules/geolocation/drive-route.js";

describe("Geoapify reverse geocode", () => {
  it("keeps the formatted address and the distance from the GPS point", () => {
    const address = addressFromGeoapify({
      results: [{ formatted: "12 Allen Avenue, Ikeja, Lagos, Nigeria", distance: 18.4, result_type: "building" }],
    });
    expect(address).toEqual({
      formatted: "12 Allen Avenue, Ikeja, Lagos, Nigeria",
      distanceMeters: 18.4,
      resultType: "building",
    });
  });

  it("returns null when Geoapify has no address", () => {
    expect(addressFromGeoapify({ results: [] })).toBeNull();
    expect(addressFromGeoapify(null)).toBeNull();
  });

  it("turns a Geoapify driving line into map positions that end at the GPS point", () => {
    const route = routeFromGeoapify({
      features: [{
        properties: { distance: 2400, time: 420 },
        geometry: { type: "LineString", coordinates: [[3.35, 6.6], [3.36, 6.61]] },
      }],
    });
    expect(route).toEqual({
      distanceMeters: 2400,
      timeSeconds: 420,
      positions: [[6.6, 3.35], [6.61, 3.36]],
    });
  });
});

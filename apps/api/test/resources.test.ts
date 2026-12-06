import { describe, expect, it } from "vitest";
import {
  canCreateRole,
  createStationSchema,
  estimatorForStrategy,
  officerAssignmentSchema,
  rankDispatchCandidates,
  type DispatchCandidate,
  type TravelEstimator,
} from "@resqlink/shared";
import { buildApp } from "../src/app.js";

const target = {
  latitude: 6.6018,
  longitude: 3.3515,
  stationId: "station-ikeja",
  currentUnitId: null,
  mode: "primary" as const,
};

function candidate(overrides: Partial<DispatchCandidate> = {}): DispatchCandidate {
  return {
    id: "unit-1",
    callSign: "LGS-RRS-01",
    status: "available",
    latitude: 6.605,
    longitude: 3.355,
    stationId: "station-ikeja",
    stationStatus: "active",
    stationLatitude: 6.6018,
    stationLongitude: 3.3515,
    jurisdictionRadiusMeters: 5000,
    simulated: true,
    ...overrides,
  };
}

describe("station creation", () => {
  it("accepts a station with coordinates, jurisdiction, and routing strategy", () => {
    const parsed = createStationSchema.parse({
      commandId: "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50",
      name: "Demo Ikeja",
      code: "ikeja-01",
      address: "Demo address",
      phone: "08030000001",
      latitude: 6.6018,
      longitude: 3.3515,
      jurisdictionRadiusMeters: 4000,
      routingStrategy: "gps_availability",
    });
    expect(parsed.code).toBe("IKEJA-01");
    expect(parsed.jurisdictionRadiusMeters).toBe(4000);
    expect(parsed.routingStrategy).toBe("gps_availability");
  });

  it("rejects a station code that is too short", () => {
    const result = createStationSchema.safeParse({
      commandId: "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50",
      name: "Demo",
      code: "A",
      address: "Demo address",
      latitude: 6.6,
      longitude: 3.3,
    });
    expect(result.success).toBe(false);
  });
});

describe("officer assignment", () => {
  it("lets a station administrator assign an officer and not a command administrator", () => {
    expect(canCreateRole("station_admin", "officer")).toBe(true);
    expect(canCreateRole("station_admin", "dispatcher")).toBe(true);
    expect(canCreateRole("station_admin", "command_admin")).toBe(false);
    expect(canCreateRole("command_admin", "station_admin")).toBe(true);
    expect(canCreateRole("officer", "officer")).toBe(false);
  });

  it("accepts a station and unit assignment and rejects a platform role", () => {
    const parsed = officerAssignmentSchema.parse({
      role: "officer",
      stationId: "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50",
      unitId: "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f51",
      commandId: null,
    });
    expect(parsed.role).toBe("officer");
    expect(officerAssignmentSchema.safeParse({ role: "platform_admin" }).success).toBe(false);
  });
});

describe("unit availability and dispatch eligibility", () => {
  it("keeps an unavailable or inactive unit out of the ranking", () => {
    const rankings = rankDispatchCandidates(
      [
        candidate({ id: "busy", status: "unavailable", latitude: 6.602, longitude: 3.352 }),
        candidate({ id: "closed", stationStatus: "inactive" }),
        candidate({ id: "ready" }),
      ],
      target,
    );
    expect(rankings.find((row) => row.id === "busy")?.eligible).toBe(false);
    expect(rankings.find((row) => row.id === "closed")?.eligible).toBe(false);
    expect(rankings[0]?.id).toBe("ready");
  });

  it("does not choose a closer unit outside the assigned station for a primary dispatch", () => {
    const rankings = rankDispatchCandidates(
      [
        candidate({ id: "outside", stationId: "station-other", latitude: 6.602, longitude: 3.352 }),
        candidate({ id: "inside", latitude: 6.62, longitude: 3.37 }),
      ],
      target,
    );
    expect(rankings.find((row) => row.id === "outside")?.reason).toBe("Outside the station jurisdiction.");
    expect(rankings[0]?.id).toBe("inside");
  });

  it("allows a backup unit from another station and rejects a unit with no shared location", () => {
    const rankings = rankDispatchCandidates(
      [
        candidate({ id: "away", stationId: "station-other" }),
        candidate({ id: "blind", latitude: null, longitude: null }),
      ],
      { ...target, mode: "backup" },
    );
    const away = rankings.find((row) => row.id === "away");
    expect(away?.eligible).toBe(true);
    expect(away?.score ?? 0).toBeGreaterThan(5000);
    expect(rankings.find((row) => row.id === "blind")?.eligible).toBe(false);
  });

  it("uses an injected road estimator when one is configured", () => {
    const road: TravelEstimator = {
      id: "road",
      estimate: () => ({ meters: 1800, source: "road" }),
    };
    const [ranking] = rankDispatchCandidates([candidate()], target, estimatorForStrategy("road_when_configured", road));
    expect(ranking?.travel?.source).toBe("road");
    expect(ranking?.score).toBe(1800);
    const fallback = estimatorForStrategy("road_when_configured", null);
    expect(fallback.id).toBe("gps");
  });
});

describe("resource routes require a session", () => {
  it("rejects station, unit, officer, and dispatch actions without authentication", async () => {
    const app = await buildApp();
    const id = "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50";
    const calls = [
      app.inject({ method: "GET", url: `/api/v1/stations/${id}` }),
      app.inject({ method: "PATCH", url: `/api/v1/stations/${id}`, payload: { name: "Demo" } }),
      app.inject({ method: "POST", url: `/api/v1/stations/${id}/activate` }),
      app.inject({ method: "PATCH", url: `/api/v1/units/${id}`, payload: { shiftLabel: "Day" } }),
      app.inject({ method: "GET", url: `/api/v1/incidents/${id}/recommendations` }),
      app.inject({ method: "POST", url: `/api/v1/incidents/${id}/reassign`, payload: { unitId: id } }),
      app.inject({ method: "POST", url: `/api/v1/incidents/${id}/backup`, payload: { unitId: id } }),
      app.inject({ method: "POST", url: `/api/v1/incidents/${id}/assignments/${id}/acknowledge` }),
      app.inject({ method: "PATCH", url: `/api/v1/users/${id}/assignment`, payload: { role: "officer" } }),
      app.inject({ method: "POST", url: `/api/v1/users/${id}/reset-password` }),
      app.inject({ method: "GET", url: `/api/v1/users/${id}/activity` }),
    ];
    const responses = await Promise.all(calls);
    expect(responses.map((response) => response.statusCode)).toEqual(responses.map(() => 401));
    await app.close();
  });
});

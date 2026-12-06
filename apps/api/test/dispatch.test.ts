import { describe, expect, it } from "vitest";
import {
  ASSIGNABLE_INCIDENT_STATUSES,
  distanceMeters,
  hasPermission,
  isAssignedIncident,
  isUnacknowledgedIncident,
  permissionsFor,
} from "@resqlink/shared";
import { buildApp } from "../src/app.js";
import type { AuthPrincipal } from "../src/lib/principal.js";
import { AppError } from "../src/lib/errors.js";
import { assertCanDispatch, assertStatusChange, type IncidentRecord } from "../src/modules/incidents/access.js";
import { incidentRealtimeEvent } from "../src/modules/incidents/events.js";
import type { IncidentStatus, RoleKey } from "@resqlink/shared";

function principal(role: RoleKey, overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    userId: "user-1",
    email: "user@resqlink.test",
    fullName: "Test User",
    tenantId: "tenant-1",
    tenantName: "Lagos",
    stationId: "station-1",
    unitId: null,
    role,
    roles: [role],
    commandId: null,
    permissions: permissionsFor(role),
    ...overrides,
  };
}

function incident(status: IncidentStatus, overrides: Partial<IncidentRecord> = {}): IncidentRecord {
  return {
    id: "incident-1",
    tenantId: "tenant-1",
    stationId: "station-1",
    reporterUserId: "citizen-1",
    status,
    assignments: [],
    ...overrides,
  } as IncidentRecord;
}

describe("dispatch assignment and status transitions", () => {
  it("lets a dispatcher acknowledge, escalate, and assign an open incident", () => {
    const dispatcher = principal("dispatcher");
    expect(ASSIGNABLE_INCIDENT_STATUSES).toEqual(["reported", "acknowledged", "escalated"]);
    expect(() => assertCanDispatch(dispatcher, incident("reported"))).not.toThrow();
    expect(() => assertStatusChange(dispatcher, incident("reported"), "acknowledged")).not.toThrow();
    expect(() => assertStatusChange(dispatcher, incident("acknowledged"), "escalated")).not.toThrow();
    expect(() => assertStatusChange(dispatcher, incident("on_scene"), "resolved")).not.toThrow();
    expect(() => assertCanDispatch(dispatcher, incident("dispatched"))).toThrow(AppError);
    expect(() => assertCanDispatch(dispatcher, incident("resolved"))).toThrow(AppError);
  });

  it("classifies unacknowledged and assigned incidents for the command counts", () => {
    expect(isUnacknowledgedIncident("reported", null)).toBe(true);
    expect(isUnacknowledgedIncident("escalated", null)).toBe(true);
    expect(isUnacknowledgedIncident("acknowledged", "2026-12-06T08:00:00.000Z")).toBe(false);
    expect(isUnacknowledgedIncident("resolved", null)).toBe(false);
    expect(isAssignedIncident("dispatched")).toBe(true);
    expect(isAssignedIncident("en_route")).toBe(true);
    expect(isAssignedIncident("on_scene")).toBe(true);
    expect(isAssignedIncident("reported")).toBe(false);
  });

  it("orders nearby stations by distance", () => {
    const incidentPoint = { latitude: 6.6018, longitude: 3.3515 };
    const nearer = distanceMeters(incidentPoint, { latitude: 6.61, longitude: 3.36 });
    const farther = distanceMeters(incidentPoint, { latitude: 6.45, longitude: 3.4 });
    expect(nearer).toBeLessThan(farther);
    expect(nearer).toBeGreaterThan(500);
    expect(farther).toBeGreaterThan(nearer);
  });
});

describe("live updates and access control", () => {
  it("publishes an incident event with an id rather than a sequential reference alone", () => {
    const event = incidentRealtimeEvent("incident.created", {
      id: "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50",
      tenantId: "tenant-1",
      status: "reported",
      reference: "RQ-AB23CD",
    });
    expect(event.type).toBe("incident.created");
    expect(event.data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.data).toMatchObject({ status: "reported", reference: "RQ-AB23CD" });
  });

  it("blocks auditors, officers, and citizens from dispatch assignment", () => {
    expect(hasPermission("auditor", "incidents:assign")).toBe(false);
    expect(hasPermission("officer", "incidents:assign")).toBe(false);
    expect(hasPermission("citizen", "incidents:assign")).toBe(false);
    expect(() => assertCanDispatch(principal("auditor"), incident("reported"))).toThrow(AppError);
    expect(() => assertCanDispatch(principal("citizen", { tenantId: null }), incident("reported"))).toThrow(AppError);
    const officer = principal("officer", { userId: "officer-1", unitId: "unit-1" });
    expect(() => assertStatusChange(officer, incident("dispatched"), "en_route")).toThrow(AppError);
    expect(() =>
      assertStatusChange(
        officer,
        incident("dispatched", {
          assignments: [
            {
              id: "assignment-1",
              status: "assigned",
              officerUserId: "officer-1",
              unitId: "unit-1",
            },
          ] as IncidentRecord["assignments"],
        }),
        "en_route",
      ),
    ).not.toThrow();
    expect(() => assertStatusChange(officer, incident("reported"), "acknowledged")).toThrow(AppError);
  });

  it("rejects unauthenticated dispatch, assignment, notes, and status changes", async () => {
    const app = await buildApp();
    const id = "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50";
    const summary = await app.inject({ method: "GET", url: "/api/v1/dispatch/summary" });
    const assign = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/${id}/assign`,
      payload: { unitId: id },
    });
    const station = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/${id}/station`,
      payload: { stationId: id },
    });
    const note = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/${id}/notes`,
      payload: { body: "Checked the map." },
    });
    const status = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/${id}/status`,
      payload: { status: "acknowledged" },
    });
    expect(summary.statusCode).toBe(401);
    expect(assign.statusCode).toBe(401);
    expect(station.statusCode).toBe(401);
    expect(note.statusCode).toBe(401);
    expect(status.statusCode).toBe(401);
    await app.close();
  });
});

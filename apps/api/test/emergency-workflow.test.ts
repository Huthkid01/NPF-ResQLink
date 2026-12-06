import { afterAll, describe, expect, it } from "vitest";
import {
  beginAttempt,
  CITIZEN_STATUS_LABELS,
  coordinateSchema,
  escalationNote,
  permissionsFor,
  rankDispatchCandidates,
  severityForCategory,
  submissionFailure,
  type IncidentStatus,
  type RoleKey,
} from "@resqlink/shared";
import { refreshRotationOutcome } from "../src/modules/auth/service.js";
import { assertStatusChange, officerOwns, type IncidentRecord } from "../src/modules/incidents/access.js";
import { INCIDENT_EXPORT_COLUMNS } from "../src/modules/incidents/service.js";
import { dashboardAttempt, smsAttempt, webPushAttempt } from "../src/modules/notifications/adapters.js";
import type { AuthPrincipal } from "../src/lib/principal.js";
import { staffRealtimeRooms } from "../src/realtime/rooms.js";
import { prisma } from "../src/plugins/prisma.js";
import { principalFromUserId } from "../src/modules/auth/service.js";
import { acknowledgeAssignment, assignUnit } from "../src/modules/dispatch/service.js";
import { changeIncidentStatus, createSos, trackByToken } from "../src/modules/incidents/service.js";
import { deliverNotification } from "../src/modules/notifications/service.js";

function principal(role: RoleKey, overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    userId: role === "officer" ? "officer-1" : "dispatcher-1",
    email: `${role}@resqlink.test`,
    fullName: role,
    tenantId: "tenant-1",
    tenantName: "Lagos",
    stationId: "station-1",
    unitId: role === "officer" ? "unit-1" : null,
    role,
    roles: [role],
    commandId: "command-1",
    permissions: permissionsFor(role),
    ...overrides,
  };
}

function incident(status: IncidentStatus, overrides: Partial<IncidentRecord> = {}): IncidentRecord {
  return {
    id: "incident-1",
    tenantId: "tenant-1",
    stationId: "station-1",
    commandId: "command-1",
    reporterUserId: null,
    status,
    assignments: [],
    ...overrides,
  } as IncidentRecord;
}

const meta = { ip: null, userAgent: "workflow-test" };

describe("emergency workflow claims", () => {
  it("stores a kidnapping report without treating submission as dispatcher acknowledgement", () => {
    expect(severityForCategory("kidnapping")).toBe("critical");
    expect(coordinateSchema.safeParse({ latitude: 6.6018, longitude: 3.3515, accuracyMeters: 12 }).success).toBe(true);
    expect(submissionFailure(null).received).toBe(false);
    expect(submissionFailure(0).received).toBe(false);
    expect(submissionFailure(503).received).toBe(false);
    expect(submissionFailure(503).message).toContain("not accepted");

    const attempt = beginAttempt(null, false);
    const retry = beginAttempt(attempt, false);
    expect(retry.clientRequestId).toBe(attempt.clientRequestId);

    const created = incident("reported");
    expect(created.acknowledgedAt).toBeUndefined();
    expect(CITIZEN_STATUS_LABELS.reported).toBe("Submitted");
    expect(escalationNote("reported")).toContain("not acknowledged");
    expect(escalationNote("acknowledged")).toContain("no unit was assigned");
    expect(escalationNote("acknowledged")).not.toContain("not acknowledged");
  });

  it("walks acknowledge, assign, accept, en route, arrived, and resolved with separate acknowledgement", () => {
    const dispatcher = principal("dispatcher");
    const officer = principal("officer");
    const steps: IncidentStatus[] = ["reported", "acknowledged", "dispatched", "en_route", "on_scene", "resolved"];
    let current = incident("reported", { acknowledgedAt: null });

    assertStatusChange(dispatcher, current, "acknowledged");
    current = incident("acknowledged", {
      acknowledgedAt: new Date("2026-12-06T09:00:00.000Z"),
      assignments: [],
    });
    expect(current.acknowledgedAt).not.toBeNull();
    expect(CITIZEN_STATUS_LABELS[current.status]).toBe("Acknowledged");

    assertStatusChange(dispatcher, current, "dispatched");
    current = incident("dispatched", {
      acknowledgedAt: current.acknowledgedAt,
      currentUnitId: "unit-1",
      assignments: [{ id: "assignment-1", unitId: "unit-1", officerUserId: officer.userId, status: "assigned" } as IncidentRecord["assignments"][number]],
    });
    expect(officerOwns(officer, current)).toBe(true);
    expect(CITIZEN_STATUS_LABELS.dispatched).toBe("Unit Assigned");

    current = incident("dispatched", {
      ...current,
      assignments: [{ id: "assignment-1", unitId: "unit-1", officerUserId: officer.userId, status: "accepted" } as IncidentRecord["assignments"][number]],
    });
    expect(officerOwns(officer, current)).toBe(true);

    for (const next of ["en_route", "on_scene", "resolved"] as const) {
      assertStatusChange(officer, current, next);
      current = incident(next, {
        acknowledgedAt: current.acknowledgedAt,
        currentUnitId: "unit-1",
        assignments: current.assignments,
      });
    }

    expect(steps).toEqual(["reported", "acknowledged", "dispatched", "en_route", "on_scene", "resolved"]);
    expect(CITIZEN_STATUS_LABELS.en_route).toBe("Response En Route");
    expect(CITIZEN_STATUS_LABELS.on_scene).toBe("Officer Arrived");
    expect(CITIZEN_STATUS_LABELS.resolved).toBe("Resolved");
    expect(() =>
      assertStatusChange(
        officer,
        incident("reported", {
          assignments: [
            {
              id: "assignment-1",
              unitId: "unit-1",
              officerUserId: officer.userId,
              status: "assigned",
            } as IncidentRecord["assignments"][number],
          ],
        }),
        "acknowledged",
      ),
    ).toThrow(/Officers can update/);
  });

  it("does not claim SMS, push, or dispatcher receipt when delivery did not succeed", () => {
    const unconfigured = smsAttempt("none", null);
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.detail).toContain("No SMS was sent");
    const rejected = smsAttempt("http", 503);
    expect(rejected.ok).toBe(false);
    expect(rejected.detail).toContain("No SMS was sent");
    const unreachable = smsAttempt("http", null);
    expect(unreachable.ok).toBe(false);
    expect(smsAttempt("http", 202).ok).toBe(true);

    expect(webPushAttempt(false, 0, null).detail).toContain("No push was sent");
    expect(webPushAttempt(true, 0, null).detail).toContain("No push was sent");
    expect(webPushAttempt(true, 1, false).ok).toBe(false);
    expect(dashboardAttempt().detail).toContain("not a dispatcher acknowledgement");
  });

  it("scopes realtime rooms and keeps GPS and phone out of the incident export", () => {
    const officerRooms = staffRealtimeRooms(principal("officer"));
    expect(officerRooms).toContain("unit:unit-1");
    expect(officerRooms.some((room) => room.startsWith("tenant:"))).toBe(false);
    const dispatcherRooms = staffRealtimeRooms(principal("dispatcher"));
    expect(dispatcherRooms).toContain("station:station-1");
    expect(dispatcherRooms.some((room) => room.startsWith("tenant:"))).toBe(false);
    expect(staffRealtimeRooms(principal("tenant_admin", { stationId: null, unitId: null }))).toContain("tenant:tenant-1");
    expect(refreshRotationOutcome(1)).toBe("issued");
    expect(refreshRotationOutcome(0)).toBe("reuse");
    expect(INCIDENT_EXPORT_COLUMNS).not.toContain("latitude");
    expect(INCIDENT_EXPORT_COLUMNS).not.toContain("longitude");
    expect(INCIDENT_EXPORT_COLUMNS).not.toContain("phone");
  });

  it("rejects unavailable units and inactive stations", () => {
    const candidate = {
      id: "unit-1",
      callSign: "LGS-RRS-01",
      status: "unavailable",
      latitude: 6.6,
      longitude: 3.35,
      stationId: "station-1",
      stationStatus: "active" as const,
      stationLatitude: 6.6,
      stationLongitude: 3.35,
      jurisdictionRadiusMeters: 5000,
      simulated: true,
    };
    const target = { latitude: 6.6018, longitude: 3.3515, stationId: "station-1", currentUnitId: null, mode: "primary" as const };
    expect(rankDispatchCandidates([candidate], target)[0]?.eligible).toBe(false);
    expect(rankDispatchCandidates([{ ...candidate, status: "available", stationStatus: "inactive" }], target)[0]?.reason).toBe("Station is inactive.");
    expect(rankDispatchCandidates([{ ...candidate, status: "available" }], target)[0]?.eligible).toBe(true);
  });
});

async function postgisReady(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT PostGIS_Version()`;
    return true;
  } catch {
    return false;
  }
}

const liveDatabase = await postgisReady();

afterAll(async () => {
  await prisma.$disconnect();
});

describe.skipIf(!liveDatabase)("live kidnapping workflow", () => {
  it("creates the incident, records acknowledgement separately, and lets the citizen see each status", async () => {
    const dispatcherUser = await prisma.user.findUnique({ where: { email: "ikeja.dispatch@resqlink.test" } });
    const officerUser = await prisma.user.findUnique({ where: { email: "ikeja.officer@resqlink.test" } });
    const unit = await prisma.responseUnit.findFirst({ where: { callSign: "LGS-RRS-01", deletedAt: null } });
    expect(dispatcherUser).toBeTruthy();
    expect(officerUser).toBeTruthy();
    expect(unit?.status).toBe("available");
    if (!dispatcherUser || !officerUser || !unit) return;

    const dispatcher = await principalFromUserId(dispatcherUser.id);
    const officer = await principalFromUserId(officerUser.id);
    const clientRequestId = crypto.randomUUID();
    let incidentId: string | null = null;
    try {
      const created = await createSos({
        auth: null,
        category: "kidnapping",
        phone: "08031234567",
        latitude: 6.6018,
        longitude: 3.3515,
        accuracyMeters: 15,
        clientRequestId,
        description: "Workflow test",
        meta,
      });
      incidentId = created.incident.id;
      expect(created.alreadyReceived).toBe(false);
      expect(created.simulation).toBe(true);
      expect(created.incident.status).toBe("reported");
      expect(created.incident.latitude).toBe(6.6018);
      expect(created.incident.acknowledgedAt).toBeNull();
      expect(created.externalAlerts.sms).toBe("not_configured");
      const trackingToken = created.trackingToken;
      if (!trackingToken) throw new Error("The stored report did not return a tracking token.");

      const replay = await createSos({
        auth: null,
        category: "kidnapping",
        phone: "08031234567",
        latitude: 6.6018,
        longitude: 3.3515,
        clientRequestId,
        meta,
      });
      expect(replay.alreadyReceived).toBe(true);
      expect(replay.incident.id).toBe(incidentId);

      const acknowledged = await changeIncidentStatus(dispatcher, incidentId, "acknowledged", undefined, meta);
      expect(acknowledged.data.status).toBe("acknowledged");
      expect(acknowledged.data.acknowledgedAt).toBeTruthy();
      expect((await trackByToken(trackingToken)).data.status).toBe("acknowledged");

      const assigned = await assignUnit(dispatcher, incidentId, unit.id, meta);
      expect(assigned.status).toBe("dispatched");
      const assignment = assigned.assignments.find((row) => row.unitId === unit.id);
      expect(assignment).toBeTruthy();
      if (!assignment) return;
      const accepted = await acknowledgeAssignment(officer, incidentId, assignment.id, meta);
      expect(accepted.data.assignments.find((row) => row.id === assignment.id)?.status).toBe("accepted");

      await changeIncidentStatus(officer, incidentId, "en_route", undefined, meta);
      expect((await trackByToken(trackingToken)).data.status).toBe("en_route");
      await changeIncidentStatus(officer, incidentId, "on_scene", undefined, meta);
      expect(CITIZEN_STATUS_LABELS[(await trackByToken(trackingToken)).data.status]).toBe("Officer Arrived");
      await changeIncidentStatus(officer, incidentId, "resolved", undefined, meta);
      expect((await trackByToken(trackingToken)).data.status).toBe("resolved");

      const notices = await prisma.notification.findMany({ where: { incidentId } });
      expect(notices.every((row) => row.channel === "in_app")).toBe(true);
      for (const notice of notices) await deliverNotification(notice.id);
      const published = await prisma.notification.findMany({ where: { incidentId } });
      expect(published.every((row) => row.deliveryStatus === "published")).toBe(true);
      expect(published.every((row) => row.deliveredAt == null)).toBe(true);
    } finally {
      if (incidentId) await prisma.incident.delete({ where: { id: incidentId } }).catch(() => undefined);
      await prisma.responseUnit.update({ where: { id: unit.id }, data: { status: "available" } }).catch(() => undefined);
    }
  });
});

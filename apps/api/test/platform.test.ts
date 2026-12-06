import { describe, expect, it } from "vitest";
import {
  OPERATIONS_CSV_COLUMNS,
  cohortFromFacts,
  falseAlarmRate,
  hasPermission,
  minutesBetween,
  splitOperationalFacts,
  toOperationsCsv,
  type IncidentFact,
} from "@resqlink/shared";
import { buildApp } from "../src/app.js";
import { resolveTenantId } from "../src/lib/tenant.js";
import type { AuthPrincipal } from "../src/lib/principal.js";

function fact(overrides: Partial<IncidentFact> = {}): IncidentFact {
  return {
    reference: "RQ-DEMO1",
    simulated: true,
    category: "sos",
    severity: "high",
    status: "resolved",
    stationCode: "IKEJA",
    jurisdiction: "Lagos",
    createdAt: "2026-12-06T08:00:00.000Z",
    acknowledgedAt: "2026-12-06T08:04:00.000Z",
    assignedAt: "2026-12-06T08:10:00.000Z",
    onSceneAt: "2026-12-06T08:20:00.000Z",
    resolvedAt: "2026-12-06T09:00:00.000Z",
    falseAlarm: false,
    ...overrides,
  };
}

function principal(role: AuthPrincipal["role"], tenantId: string | null): AuthPrincipal {
  return {
    userId: "user-1",
    email: "user@resqlink.test",
    fullName: "Test User",
    tenantId,
    tenantName: tenantId ? "Lagos" : null,
    stationId: null,
    unitId: null,
    role,
    roles: [role],
    commandId: null,
    permissions: [],
  };
}

describe("platform authorization", () => {
  it("keeps tenant administrators out of global platform permissions", () => {
    expect(hasPermission("tenant_admin", "tenants:manage")).toBe(false);
    expect(hasPermission("tenant_admin", "tenants:read")).toBe(false);
    expect(hasPermission("tenant_admin", "system:read")).toBe(false);
    expect(hasPermission("platform_admin", "tenants:manage")).toBe(true);
    expect(hasPermission("platform_admin", "system:read")).toBe(true);
  });

  it("rejects a tenant administrator request for another tenant", () => {
    const admin = principal("tenant_admin", "tenant-lagos");
    expect(() => resolveTenantId(admin, "tenant-fct")).toThrow(/another command/);
    expect(resolveTenantId(admin, "tenant-lagos")).toBe("tenant-lagos");
    expect(resolveTenantId(principal("platform_admin", null), "tenant-fct")).toBe("tenant-fct");
  });
});

describe("operational analytics", () => {
  it("separates simulated demo statistics from operational statistics", () => {
    const report = splitOperationalFacts([
      fact({ reference: "RQ-SIM", simulated: true, category: "sos" }),
      fact({ reference: "RQ-LIVE", simulated: false, category: "crime", jurisdiction: "FCT", stationCode: "GWAR" }),
    ]);
    expect(report.simulated.total).toBe(1);
    expect(report.operational.total).toBe(1);
    expect(report.operational.byCategory[0]?.key).toBe("crime");
    expect(report.operational.byJurisdiction[0]?.key).toBe("FCT");
    expect(report.simulated.byStation[0]?.key).toBe("IKEJA");
  });

  it("calculates acknowledgement, assignment, arrival, resolution, and false-alarm rate", () => {
    const cohort = cohortFromFacts([
      fact({ falseAlarm: true, status: "cancelled" }),
      fact({ reference: "RQ-DEMO2", falseAlarm: false, status: "cancelled", acknowledgedAt: null }),
    ]);
    expect(minutesBetween("2026-12-06T08:00:00.000Z", "2026-12-06T08:04:00.000Z")).toBe(4);
    expect(cohort.acknowledgement.meanMinutes).toBe(4);
    expect(cohort.assignment.meanMinutes).toBe(10);
    expect(cohort.arrival.meanMinutes).toBe(20);
    expect(cohort.resolution.meanMinutes).toBe(60);
    expect(cohort.falseAlarms).toBe(1);
    expect(cohort.cancelled).toBe(2);
    expect(falseAlarmRate(2, 1)).toBe(50);
    expect(cohort.falseAlarmRate).toBe(50);
  });

  it("exports operational rows without citizen GPS or contact fields", () => {
    const csv = toOperationsCsv([fact({ reference: "RQ-SAFE", jurisdiction: "Lagos, Island" })]);
    const header = csv.split("\n")[0];
    expect(header?.split(",")).toEqual([...OPERATIONS_CSV_COLUMNS]);
    expect(csv).toContain("RQ-SAFE");
    expect(csv).toContain("\"Lagos, Island\"");
    expect(csv.toLowerCase()).not.toContain("latitude");
    expect(csv.toLowerCase()).not.toContain("longitude");
    expect(csv.toLowerCase()).not.toContain("phone");
    expect(csv.toLowerCase()).not.toContain("description");
  });
});

describe("platform routes require a super admin session", () => {
  it("rejects platform, analytics export, and tenant routes without authentication", async () => {
    const app = await buildApp();
    const id = "8d2b6c2e-6e0a-4a1e-9c1a-0b1c2d3e4f50";
    const responses = await Promise.all([
      app.inject({ method: "GET", url: "/api/v1/platform/overview" }),
      app.inject({ method: "GET", url: `/api/v1/platform/tenants/${id}` }),
      app.inject({ method: "POST", url: `/api/v1/platform/tenants/${id}/suspend` }),
      app.inject({ method: "GET", url: "/api/v1/platform/roles" }),
      app.inject({ method: "GET", url: "/api/v1/platform/contracts" }),
      app.inject({ method: "PATCH", url: "/api/v1/platform/configuration", payload: { maintenanceMessage: "", supportContact: "" } }),
      app.inject({ method: "GET", url: "/api/v1/analytics/operations.csv" }),
      app.inject({ method: "GET", url: "/api/v1/tenants" }),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual(responses.map(() => 401));
    await app.close();
  });
});

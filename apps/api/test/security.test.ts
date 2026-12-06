import { describe, expect, it } from "vitest";
import {
  escalationTarget,
  hasPermission,
  normalizeNigerianPhone,
  severityForCategory,
} from "@resqlink/shared";
import { assertCanReadIncident, incidentReadWhere, assertStatusChange, type IncidentRecord } from "../src/modules/incidents/access.js";
import { assertSameTenant, bindTenantContext, resolveTenantId, tenantScope } from "../src/lib/tenant.js";
import type { AuthPrincipal } from "../src/lib/principal.js";
import type { IncidentStatus, RoleKey } from "@resqlink/shared";
import { permissionsFor } from "@resqlink/shared";
import { AppError } from "../src/lib/errors.js";

function principal(role: RoleKey, overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    userId: "user-1",
    email: "user@resqlink.test",
    fullName: "Test User",
    tenantId: "tenant-1",
    tenantName: "Lagos",
    stationId: null,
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

describe("tenant isolation", () => {
  it("limits a dispatcher to their own command and station", () => {
    const dispatcher = principal("dispatcher", { stationId: "station-1" });
    expect(incidentReadWhere(dispatcher)).toEqual({ tenantId: "tenant-1", stationId: "station-1" });
    expect(() => incidentReadWhere(dispatcher, "tenant-2")).toThrow(AppError);
  });

  it("does not let a citizen-supplied tenant id widen access", () => {
    const citizen = principal("citizen", { userId: "citizen-1", tenantId: null, tenantName: null });
    expect(incidentReadWhere(citizen, "tenant-2")).toEqual({ reporterUserId: "citizen-1" });
  });

  it("lets a platform administrator narrow by an explicit tenant", () => {
    expect(resolveTenantId(principal("platform_admin", { tenantId: null }), "tenant-9")).toBe("tenant-9");
    expect(incidentReadWhere(principal("platform_admin", { tenantId: null }))).toEqual({});
  });

  it("keeps a command administrator inside one command area", () => {
    const admin = principal("command_admin", { commandId: "command-ikeja" });
    expect(incidentReadWhere(admin)).toEqual({ tenantId: "tenant-1", commandId: "command-ikeja" });
    expect(() => assertCanReadIncident(admin, incident("reported", { commandId: "command-island" }))).toThrow(AppError);
  });

  it("keeps officers on their own assignments inside their command", () => {
    const officer = principal("officer", { userId: "officer-1", unitId: "unit-1", stationId: "station-1" });
    expect(incidentReadWhere(officer)).toMatchObject({
      tenantId: "tenant-1",
      assignments: { some: { OR: [{ officerUserId: "officer-1" }, { unitId: "unit-1" }] } },
    });
  });
});

describe("Tenant A cannot access Tenant B", () => {
  const tenantA = principal("dispatcher", { tenantId: "tenant-a", stationId: "station-a" });
  const tenantBIncident = incident("reported", { tenantId: "tenant-b", stationId: "station-b" });

  it("rejects Tenant B incidents, stations, users, and reports", () => {
    expect(() => incidentReadWhere(tenantA, "tenant-b")).toThrow(AppError);
    expect(() => assertCanReadIncident(tenantA, tenantBIncident)).toThrow(AppError);
    expect(() => assertSameTenant(tenantA, "tenant-b")).toThrow(AppError);
    expect(() => tenantScope(tenantA, "tenant-b")).toThrow(AppError);
    expect(() => bindTenantContext(tenantA, "tenant-b")).toThrow(AppError);
    expect(tenantScope(tenantA)).toEqual({ tenantId: "tenant-a" });
    expect(incidentReadWhere(tenantA)).toEqual({ tenantId: "tenant-a", stationId: "station-a" });
  });

  it("does not let a tenant administrator read another tenant by id", () => {
    const admin = principal("tenant_admin", { tenantId: "tenant-a" });
    expect(() => resolveTenantId(admin, "tenant-b")).toThrow(AppError);
    expect(() => assertCanReadIncident(admin, tenantBIncident)).toThrow(AppError);
  });

  it("does not grant a read-only auditor dispatch permissions", () => {
    expect(hasPermission("auditor", "incidents:assign")).toBe(false);
    expect(hasPermission("auditor", "users:manage")).toBe(false);
    expect(hasPermission("auditor", "incidents:read")).toBe(true);
    expect(hasPermission("command_admin", "incidents:assign")).toBe(true);
  });
});

describe("authorization", () => {
  it("does not grant citizens dispatch or administration permissions", () => {
    expect(hasPermission("citizen", "incidents:assign")).toBe(false);
    expect(hasPermission("citizen", "tenants:manage")).toBe(false);
    expect(hasPermission("citizen", "audit:read")).toBe(false);
    expect(hasPermission("citizen", "incidents:create")).toBe(true);
  });

  it("allows a citizen to cancel only their own new report", () => {
    const citizen = principal("citizen", { userId: "citizen-1", tenantId: null });
    expect(() => assertStatusChange(citizen, incident("reported"), "cancelled")).not.toThrow();
    expect(() => assertStatusChange(citizen, incident("reported"), "acknowledged")).toThrow(AppError);
    expect(() =>
      assertStatusChange(citizen, incident("reported", { reporterUserId: "someone-else" }), "cancelled"),
    ).toThrow(AppError);
  });

  it("rejects invalid dispatcher transitions and allows acknowledgement", () => {
    const dispatcher = principal("dispatcher", { stationId: "station-1" });
    expect(() => assertStatusChange(dispatcher, incident("reported"), "acknowledged")).not.toThrow();
    expect(() => assertStatusChange(dispatcher, incident("reported"), "resolved")).toThrow(/Cannot move/);
  });

  it("hides another station's incident from a station dispatcher", () => {
    const dispatcher = principal("dispatcher", { stationId: "station-1" });
    expect(() => assertStatusChange(dispatcher, incident("reported", { stationId: "station-2" }), "acknowledged")).toThrow(
      AppError,
    );
  });
});

describe("emergency domain rules", () => {
  it("normalizes Nigerian mobile numbers and rejects other countries", () => {
    expect(normalizeNigerianPhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("+2348031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("+14155552671")).toBeNull();
    expect(normalizeNigerianPhone("12345")).toBeNull();
  });

  it("derives severity on the server from the reported category", () => {
    expect(severityForCategory("crime")).toBe("critical");
    expect(severityForCategory("fire")).toBe("critical");
    expect(severityForCategory("medical")).toBe("high");
    expect(severityForCategory("other")).toBe("medium");
  });

  it("escalates only reports that are still waiting", () => {
    expect(escalationTarget("reported")).toBe("escalated");
    expect(escalationTarget("acknowledged")).toBe("escalated");
    expect(escalationTarget("dispatched")).toBeNull();
    expect(escalationTarget("resolved")).toBeNull();
  });
});

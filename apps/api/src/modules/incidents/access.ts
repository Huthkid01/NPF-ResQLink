import type { CitizenLocationUpdate, Incident, IncidentAssignment, IncidentNote, IncidentStatusHistory, PoliceStation, ResponseUnit, User } from "@prisma/client";
import {
  ASSIGNABLE_INCIDENT_STATUSES,
  OFFICER_STATUS_TARGETS,
  canTransition,
  hasPermission,
  type IncidentStatus,
} from "@resqlink/shared";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal } from "../../lib/principal.js";
import { assertSameTenant, requireTenantId, resolveTenantId } from "../../lib/tenant.js";

type AssignmentWithUnit = IncidentAssignment & {
  unit: Pick<ResponseUnit, "id" | "callSign" | "type" | "status">;
  officer: Pick<User, "id" | "fullName"> | null;
};

export type IncidentRecord = Incident & {
  station: Pick<PoliceStation, "id" | "name" | "code" | "phone"> | null;
  assignments: AssignmentWithUnit[];
  statusHistory?: IncidentStatusHistory[];
  locations?: CitizenLocationUpdate[];
  notes?: Array<IncidentNote & { author: Pick<User, "id" | "fullName"> }>;
};

export function officerOwns(auth: AuthPrincipal, incident: IncidentRecord): boolean {
  return incident.assignments.some(
    (assignment) =>
      (assignment.status === "assigned" || assignment.status === "accepted") &&
      (assignment.officerUserId === auth.userId || (auth.unitId != null && assignment.unitId === auth.unitId)),
  );
}

export function assertCanDispatch(auth: AuthPrincipal, incident: IncidentRecord): void {
  assertCanReadIncident(auth, incident);
  if (!hasPermission(auth.role, "incidents:assign")) {
    throw new AppError("FORBIDDEN", "You cannot dispatch response units.", 403);
  }
  if (!(ASSIGNABLE_INCIDENT_STATUSES as readonly string[]).includes(incident.status)) {
    throw new AppError("INVALID_TRANSITION", "This incident cannot be assigned from its current status.", 409);
  }
}

export function incidentReadWhere(auth: AuthPrincipal, requestedTenantId?: string | null) {
  if (auth.role === "citizen") {
    return { reporterUserId: auth.userId };
  }

  if (auth.role === "officer") {
    const tenantId = requireTenantId(auth);
    if (requestedTenantId && requestedTenantId !== tenantId) {
      throw new AppError("TENANT_FORBIDDEN", "You cannot access another command.", 403);
    }
    return {
      tenantId,
      assignments: {
        some: {
          OR: [
            { officerUserId: auth.userId },
            ...(auth.unitId ? [{ unitId: auth.unitId }] : []),
          ],
        },
      },
    };
  }

  const tenantId = resolveTenantId(auth, requestedTenantId);
  if (auth.role === "platform_admin") {
    return tenantId ? { tenantId } : {};
  }
  if (!tenantId) {
    throw new AppError("TENANT_REQUIRED", "This account is not assigned to a command.", 403);
  }
  if (auth.role === "command_admin") {
    if (!auth.commandId) {
      throw new AppError("COMMAND_REQUIRED", "This account is not assigned to a command area.", 403);
    }
    return { tenantId, commandId: auth.commandId };
  }
  if ((auth.role === "dispatcher" || auth.role === "station_admin") && auth.stationId) {
    return { tenantId, stationId: auth.stationId };
  }
  return { tenantId };
}

export function assertCanReadIncident(auth: AuthPrincipal, incident: IncidentRecord): void {
  if (auth.role === "citizen") {
    if (incident.reporterUserId !== auth.userId) {
      throw new AppError("NOT_FOUND", "Incident not found.", 404);
    }
    return;
  }
  if (auth.role === "platform_admin") return;
  if (auth.tenantId !== incident.tenantId) {
    throw new AppError("NOT_FOUND", "Incident not found.", 404);
  }
  if (auth.role === "command_admin" && incident.commandId !== auth.commandId) {
    throw new AppError("NOT_FOUND", "Incident not found.", 404);
  }
  if ((auth.role === "dispatcher" || auth.role === "station_admin") && auth.stationId) {
    if (incident.stationId !== auth.stationId) {
      throw new AppError("NOT_FOUND", "Incident not found.", 404);
    }
  }
  if (auth.role === "officer") {
    const assigned = incident.assignments.some(
      (assignment) =>
        assignment.officerUserId === auth.userId ||
        (auth.unitId != null && assignment.unitId === auth.unitId),
    );
    if (!assigned) throw new AppError("NOT_FOUND", "Incident not found.", 404);
  }
}

export function assertStatusChange(
  auth: AuthPrincipal,
  incident: IncidentRecord,
  to: IncidentStatus,
): void {
  assertCanReadIncident(auth, incident);
  if (!canTransition(incident.status, to)) {
    throw new AppError(
      "INVALID_TRANSITION",
      `Cannot move an incident from ${incident.status} to ${to}.`,
      409,
    );
  }
  if (auth.role === "citizen") {
    if (to !== "cancelled" || incident.status !== "reported" || !hasPermission(auth.role, "incidents:cancel_own")) {
      throw new AppError("FORBIDDEN", "You can only cancel your own new report.", 403);
    }
    return;
  }
  if (auth.role === "officer") {
    if (!OFFICER_STATUS_TARGETS.includes(to) || !officerOwns(auth, incident)) {
      throw new AppError("FORBIDDEN", "Officers can update response progress on assigned incidents.", 403);
    }
    return;
  }
  if (!hasPermission(auth.role, "incidents:update_status")) {
    throw new AppError("FORBIDDEN", "You cannot change incident status.", 403);
  }
  assertSameTenant(auth, incident.tenantId);
}

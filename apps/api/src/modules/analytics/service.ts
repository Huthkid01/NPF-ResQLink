import {
  falseAlarmRate,
  meanMinutes,
  minutesBetween,
  toOperationsCsv,
  unitUtilization,
  type CountBucket,
  type IncidentFact,
  type OperationsCohort,
} from "@resqlink/shared";
import type { Prisma } from "@prisma/client";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";
import { incidentReadWhere } from "../incidents/access.js";

export type ReportQuery = { tenantId?: string; from?: string; to?: string };

function createdRange(query: ReportQuery): { gte?: Date; lte?: Date } | undefined {
  const gte = query.from ? new Date(`${query.from}T00:00:00.000Z`) : undefined;
  const lte = query.to ? new Date(`${query.to}T23:59:59.999Z`) : undefined;
  if (!gte && !lte) return undefined;
  return { gte, lte };
}

function reportWhere(auth: AuthPrincipal, query: ReportQuery) {
  const createdAt = createdRange(query);
  return {
    ...incidentReadWhere(auth, query.tenantId),
    ...(createdAt ? { createdAt } : {}),
  };
}

type TimingRow = {
  reference: string;
  isSimulated: boolean;
  category: string;
  severity: string;
  status: string;
  createdAt: Date;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
  station: { code: string } | null;
  tenant: { region: string };
  assignments: Array<{ assignedAt: Date }>;
  statusHistory: Array<{ toStatus: string; createdAt: Date; note: string | null }>;
};

function toFact(row: TimingRow): IncidentFact {
  const onScene = row.statusHistory.find((entry) => entry.toStatus === "on_scene");
  const falseAlarm = row.statusHistory.some((entry) => entry.toStatus === "cancelled" && entry.note === "false_alarm");
  return {
    reference: row.reference,
    simulated: row.isSimulated,
    category: row.category,
    severity: row.severity,
    status: row.status,
    stationCode: row.station?.code ?? null,
    jurisdiction: row.tenant.region,
    createdAt: row.createdAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    assignedAt: row.assignments[0]?.assignedAt.toISOString() ?? null,
    onSceneAt: onScene?.createdAt.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    falseAlarm,
  };
}

const factSelect = {
  reference: true,
  isSimulated: true,
  category: true,
  severity: true,
  status: true,
  createdAt: true,
  acknowledgedAt: true,
  resolvedAt: true,
  station: { select: { code: true } },
  tenant: { select: { region: true } },
  assignments: { select: { assignedAt: true }, orderBy: { assignedAt: "asc" as const }, take: 1 },
  statusHistory: { select: { toStatus: true, createdAt: true, note: true }, orderBy: { createdAt: "asc" as const } },
};

async function cohortFor(where: Prisma.IncidentWhereInput, simulated: boolean): Promise<OperationsCohort> {
  const scoped = { ...where, isSimulated: simulated };
  const [total, byCategory, bySeverity, byStation, byTenant, falseAlarms, cancelled, timing] = await Promise.all([
    prisma.incident.count({ where: scoped }),
    prisma.incident.groupBy({ by: ["category"], where: scoped, _count: { _all: true } }),
    prisma.incident.groupBy({ by: ["severity"], where: scoped, _count: { _all: true } }),
    prisma.incident.groupBy({ by: ["stationId"], where: scoped, _count: { _all: true } }),
    prisma.incident.groupBy({ by: ["tenantId"], where: scoped, _count: { _all: true } }),
    prisma.incident.count({ where: { ...scoped, statusHistory: { some: { toStatus: "cancelled", note: "false_alarm" } } } }),
    prisma.incident.count({ where: { ...scoped, status: "cancelled" } }),
    prisma.incident.findMany({ where: scoped, select: factSelect, orderBy: { createdAt: "desc" }, take: 5000 }),
  ]);
  const stationIds = byStation.map((row) => row.stationId).filter((id): id is string => id != null);
  const tenantIds = byTenant.map((row) => row.tenantId);
  const [stations, tenants] = await Promise.all([
    stationIds.length === 0 ? Promise.resolve([]) : prisma.policeStation.findMany({ where: { id: { in: stationIds } }, select: { id: true, code: true } }),
    tenantIds.length === 0 ? Promise.resolve([]) : prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, region: true } }),
  ]);
  const stationCode = new Map(stations.map((station) => [station.id, station.code]));
  const region = new Map(tenants.map((tenant) => [tenant.id, tenant.region]));
  const facts = timing.map((row) => toFact(row as TimingRow));
  const buckets = (rows: CountBucket[]) => rows.sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
  return {
    total,
    byCategory: buckets(byCategory.map((row) => ({ key: row.category, count: row._count._all }))),
    bySeverity: buckets(bySeverity.map((row) => ({ key: row.severity, count: row._count._all }))),
    byStation: buckets(byStation.map((row) => ({ key: row.stationId ? stationCode.get(row.stationId) ?? "Station" : "Unassigned", count: row._count._all }))),
    byJurisdiction: buckets(byTenant.map((row) => ({ key: region.get(row.tenantId) ?? "Unknown", count: row._count._all }))),
    acknowledgement: meanMinutes(facts.map((row) => minutesBetween(row.createdAt, row.acknowledgedAt))),
    assignment: meanMinutes(facts.map((row) => minutesBetween(row.createdAt, row.assignedAt))),
    arrival: meanMinutes(facts.map((row) => minutesBetween(row.createdAt, row.onSceneAt))),
    resolution: meanMinutes(facts.map((row) => minutesBetween(row.createdAt, row.resolvedAt))),
    falseAlarms,
    falseAlarmRate: falseAlarmRate(total, falseAlarms),
    cancelled,
  };
}

export async function operationalReport(auth: AuthPrincipal, query: ReportQuery) {
  const where = reportWhere(auth, query);
  const [simulated, operational, simulatedUnits, operationalUnits, simulatedUsed, operationalUsed] = await Promise.all([
    cohortFor(where, true),
    cohortFor(where, false),
    prisma.responseUnit.count({ where: { ...unitWhere(auth, query), isSimulated: true, deletedAt: null } }),
    prisma.responseUnit.count({ where: { ...unitWhere(auth, query), isSimulated: false, deletedAt: null } }),
    prisma.responseUnit.count({
      where: { ...unitWhere(auth, query), isSimulated: true, deletedAt: null, assignments: { some: assignmentWhere(query) } },
    }),
    prisma.responseUnit.count({
      where: { ...unitWhere(auth, query), isSimulated: false, deletedAt: null, assignments: { some: assignmentWhere(query) } },
    }),
  ]);
  return {
    data: {
      range: { from: query.from ?? null, to: query.to ?? null },
      scope: auth.role === "platform_admin" ? query.tenantId ?? "all-tenants" : "own-tenant",
      countsComplete: simulated.total <= 5000 && operational.total <= 5000,
      incidentCount: simulated.total + operational.total,
      simulated,
      operational,
      units: {
        simulated: unitUtilization(simulatedUnits, simulatedUsed),
        operational: unitUtilization(operationalUnits, operationalUsed),
      },
      falseAlarmRule: "A cancellation counts as a false alarm only when its status note is false_alarm. Other cancellations stay in the cancelled count.",
    },
  };
}

function unitWhere(auth: AuthPrincipal, query: ReportQuery) {
  const tenantId = auth.role === "platform_admin" ? query.tenantId : auth.tenantId ?? undefined;
  return {
    ...(tenantId ? { tenantId } : {}),
    ...(auth.role === "command_admin" && auth.commandId ? { station: { commandId: auth.commandId } } : {}),
    ...((auth.role === "station_admin" || auth.role === "dispatcher") && auth.stationId ? { stationId: auth.stationId } : {}),
  };
}

function assignmentWhere(query: ReportQuery) {
  const createdAt = createdRange(query);
  return createdAt ? { assignedAt: createdAt } : {};
}

export async function operationalCsv(auth: AuthPrincipal, query: ReportQuery, meta: RequestMeta) {
  const where = reportWhere(auth, query);
  const rows = await prisma.incident.findMany({
    where,
    select: factSelect,
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  await recordAudit({
    tenantId: auth.tenantId,
    actorUserId: auth.userId,
    action: auth.role === "platform_admin" ? "platform.analytics_exported" : "analytics.exported",
    entityType: "analytics",
    metadata: { from: query.from ?? null, to: query.to ?? null, tenantId: query.tenantId ?? auth.tenantId ?? null, rows: rows.length },
    ...meta,
  });
  return toOperationsCsv(rows.map((row) => toFact(row as TimingRow)));
}

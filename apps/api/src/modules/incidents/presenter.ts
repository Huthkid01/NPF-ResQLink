import { maskPhone } from "@resqlink/shared";
import type { IncidentRecord } from "./access.js";

export function toIncidentDto(incident: IncidentRecord, includePhone: boolean) {
  return {
    id: incident.id,
    tenantId: incident.tenantId,
    reference: incident.reference,
    category: incident.category,
    severity: incident.severity,
    status: incident.status,
    title: incident.title,
    description: incident.description,
    reporterPhone: includePhone ? incident.reporterPhone : maskPhone(incident.reporterPhone),
    anonymous: incident.anonymous,
    discreet: incident.discreet,
    reporterUserId: incident.anonymous ? null : incident.reporterUserId,
    commandId: incident.commandId,
    currentUnitId: incident.currentUnitId,
    latitude: incident.latitude,
    longitude: incident.longitude,
    accuracyMeters: incident.accuracyMeters,
    locationRecordedAt: incident.locationRecordedAt?.toISOString() ?? null,
    lastLatitude: incident.lastLatitude,
    lastLongitude: incident.lastLongitude,
    lastAccuracyMeters: incident.lastAccuracyMeters,
    lastLocationAt: incident.lastLocationAt?.toISOString() ?? null,
    addressText: incident.addressText,
    isSimulated: incident.isSimulated,
    acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
    resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    createdAt: incident.createdAt.toISOString(),
    updatedAt: incident.updatedAt.toISOString(),
    station: incident.station,
    assignments: incident.assignments.map((assignment) => ({
      id: assignment.id,
      status: assignment.status,
      assignedAt: assignment.assignedAt.toISOString(),
      acceptedAt: assignment.acceptedAt?.toISOString() ?? null,
      completedAt: assignment.completedAt?.toISOString() ?? null,
      unit: assignment.unit,
      officer: assignment.officer,
    })),
    statusHistory: incident.statusHistory?.map((entry) => ({
      id: entry.id,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      note: entry.note,
      actorUserId: entry.actorUserId,
      createdAt: entry.createdAt.toISOString(),
    })),
    locations: incident.locations?.map((point) => ({
      id: point.id,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracyMeters: point.accuracyMeters,
      recordedAt: point.recordedAt.toISOString(),
    })),
    notes: incident.notes?.map((note) => ({
      id: note.id,
      body: note.body,
      createdAt: note.createdAt.toISOString(),
      author: note.author,
    })),
  };
}

export const incidentListInclude = {
  station: { select: { id: true, name: true, code: true, phone: true } },
  assignments: {
    orderBy: { assignedAt: "desc" as const },
    include: {
      unit: { select: { id: true, callSign: true, type: true, status: true } },
      officer: { select: { id: true, fullName: true } },
    },
  },
};

export const incidentDetailInclude = {
  ...incidentListInclude,
  statusHistory: { orderBy: { createdAt: "asc" as const } },
  locations: { orderBy: { recordedAt: "asc" as const }, take: 50 },
  notes: {
    orderBy: { createdAt: "asc" as const },
    include: { author: { select: { id: true, fullName: true } } },
  },
};

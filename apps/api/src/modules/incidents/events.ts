import { realtime } from "../../realtime/hub.js";

export async function publishIncidentUpdate(
  type: "incident.created" | "incident.updated",
  incident: {
    id: string;
    tenantId: string;
    status: string;
    reference: string;
    stationId?: string | null;
    commandId?: string | null;
    currentUnitId?: string | null;
  },
): Promise<void> {
  const event = incidentRealtimeEvent(type, incident);
  const rooms = [`tenant:${incident.tenantId}`, `incident:${incident.id}`, "platform"];
  if (incident.stationId) rooms.push(`station:${incident.stationId}`);
  if (incident.commandId) rooms.push(`command:${incident.commandId}`);
  if (incident.currentUnitId) rooms.push(`unit:${incident.currentUnitId}`);
  await Promise.all(rooms.map((room) => realtime.publish(room, event)));
}

export function incidentRealtimeEvent(
  type: "incident.created" | "incident.updated",
  incident: { id: string; tenantId: string; status: string; reference: string },
) {
  return {
    type,
    data: {
      id: incident.id,
      tenantId: incident.tenantId,
      status: incident.status,
      reference: incident.reference,
    },
  };
}

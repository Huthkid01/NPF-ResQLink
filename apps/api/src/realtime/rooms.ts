export type RealtimePrincipal = {
  role: string;
  userId: string;
  tenantId: string | null;
  commandId: string | null;
  stationId: string | null;
  unitId: string | null;
};

/** Rooms a signed-in user may join. Officers do not receive every incident in the tenant. */
export function staffRealtimeRooms(principal: RealtimePrincipal): string[] {
  const rooms = [`user:${principal.userId}`];
  if (principal.role === "platform_admin") {
    rooms.push("platform");
    return rooms;
  }
  if ((principal.role === "tenant_admin" || principal.role === "auditor") && principal.tenantId) {
    rooms.push(`tenant:${principal.tenantId}`);
    return rooms;
  }
  if (principal.role === "command_admin" && principal.commandId) {
    rooms.push(`command:${principal.commandId}`);
    return rooms;
  }
  if ((principal.role === "dispatcher" || principal.role === "station_admin") && principal.stationId) {
    rooms.push(`station:${principal.stationId}`);
    return rooms;
  }
  if ((principal.role === "dispatcher" || principal.role === "station_admin") && principal.tenantId) {
    rooms.push(`tenant:${principal.tenantId}`);
    return rooms;
  }
  if (principal.role === "officer" && principal.unitId) rooms.push(`unit:${principal.unitId}`);
  return rooms;
}

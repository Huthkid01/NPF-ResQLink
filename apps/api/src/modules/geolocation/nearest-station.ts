import { prisma } from "../../plugins/prisma.js";

const pointTables = {
  police_stations: "police_stations",
  response_units: "response_units",
  incidents: "incidents",
} as const;

export async function setGeography(
  table: keyof typeof pointTables,
  id: string,
  longitude: number,
  latitude: number,
): Promise<void> {
  if (table === "police_stations") {
    await prisma.$executeRaw`
      UPDATE police_stations
      SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
      WHERE id = ${id}::uuid
    `;
    return;
  }
  if (table === "response_units") {
    await prisma.$executeRaw`
      UPDATE response_units
      SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
      WHERE id = ${id}::uuid
    `;
    return;
  }
  await prisma.$executeRaw`
    UPDATE incidents
    SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
    WHERE id = ${id}::uuid
  `;
}

export type NearestStation = {
  id: string;
  tenantId: string;
  commandId: string;
  name: string;
  code: string;
  isSimulated: boolean;
  distanceMeters: number;
  simulationMode: boolean;
  escalationMinutes: number;
  sosEnabled: boolean;
  tenantName: string;
};

type NearestRow = {
  id: string;
  tenant_id: string;
  command_id: string;
  name: string;
  code: string;
  is_simulated: boolean;
  distance_meters: number | string;
  simulation_mode: boolean;
  escalation_minutes: number;
  sos_enabled: boolean;
  tenant_name: string;
};

export async function findNearestStation(
  latitude: number,
  longitude: number,
): Promise<NearestStation | null> {
  const rows = await prisma.$queryRaw<NearestRow[]>`
    SELECT
      s.id,
      s.tenant_id,
      s.command_id,
      s.name,
      s.code,
      s.is_simulated,
      ST_Distance(
        s.geom,
        ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
      ) AS distance_meters,
      ts.simulation_mode,
      ts.escalation_minutes,
      ts.sos_enabled,
      t.name AS tenant_name
    FROM police_stations s
    INNER JOIN tenants t ON t.id = s.tenant_id
    INNER JOIN tenant_settings ts ON ts.tenant_id = t.id
    WHERE s.status = 'active'
      AND s.deleted_at IS NULL
      AND t.status = 'active'
      AND t.deleted_at IS NULL
      AND s.geom IS NOT NULL
    ORDER BY s.geom::geometry <-> ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    commandId: row.command_id,
    name: row.name,
    code: row.code,
    isSimulated: row.is_simulated,
    distanceMeters: Number(row.distance_meters),
    simulationMode: row.simulation_mode,
    escalationMinutes: row.escalation_minutes,
    sosEnabled: row.sos_enabled,
    tenantName: row.tenant_name,
  };
}

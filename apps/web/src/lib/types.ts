import type { IncidentCategory, IncidentSeverity, IncidentStatus } from "@resqlink/shared";

export type PublicConfig = {
  appName: string;
  simulationMode: boolean;
  country: string;
  commandIntegration: { mode: string; connected: boolean; description: string };
  smsGateway: string;
  emailGateway: string;
};

export type Incident = {
  id: string;
  tenantId: string;
  reference: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string | null;
  reporterPhone: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  lastLatitude?: number | null;
  lastLongitude?: number | null;
  lastAccuracyMeters?: number | null;
  anonymous?: boolean;
  commandId?: string | null;
  currentUnitId?: string | null;
  locationRecordedAt?: string | null;
  lastLocationAt?: string | null;
  isSimulated: boolean;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  station: { id: string; name: string; code: string; phone?: string | null } | null;
  discreet?: boolean;
  addressText?: string | null;
  assignments: Array<{
    id: string;
    status: string;
    assignedAt: string;
    unit: { id: string; callSign: string; type: string; status: string };
    officer: { id: string; fullName: string } | null;
  }>;
  statusHistory?: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: string;
  }>;
  locations?: Array<{
    id: string;
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    recordedAt: string;
  }>;
  notes?: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { id: string; fullName: string };
  }>;
};

export type DispatchSummary = {
  active: number;
  unacknowledged: number;
  assigned: number;
  unitsAvailable: number;
  unitsOnDuty: number;
  resolvedLast24h: number;
  recentResolved: Array<{
    id: string;
    reference: string;
    category: IncidentCategory;
    severity: IncidentSeverity;
    resolvedAt: string | null;
    station: { code: string; name: string } | null;
  }>;
};

export type UnitRecord = {
  id: string;
  tenantId: string;
  stationId: string;
  callSign: string;
  type: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  lastLocationAt: string | null;
  shiftLabel: string | null;
  isSimulated: boolean;
  station: { id: string; name: string; code: string; status?: string; isSimulated?: boolean };
  officers?: Array<{ id: string; fullName: string; status: string }>;
  currentIncidents?: Array<{ id: string; reference: string; status: string }>;
};

export type StationRecord = {
  id: string;
  tenantId: string;
  commandId: string;
  name: string;
  code: string;
  address: string;
  phone: string | null;
  latitude: number;
  longitude: number;
  jurisdictionRadiusMeters: number;
  routingStrategy: string;
  status: string;
  isSimulated: boolean;
  command: { id: string; name: string; code: string; type: string };
};

export type CommandRecord = {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  type: string;
};

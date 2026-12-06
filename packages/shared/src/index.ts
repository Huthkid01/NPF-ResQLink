export * from "./roles.js";
export * from "./incidents.js";
export * from "./phone.js";
export * from "./schemas.js";
export * from "./citizen.js";
export * from "./geo.js";
export * from "./dispatch-score.js";
export * from "./analytics.js";

export const DEFAULT_APP_NAME = "NPF ResQLink";

export const UNIT_TYPES = [
  "patrol",
  "rapid_response",
  "motorcycle",
  "foot",
  "ambulance_liaison",
] as const;

export type UnitType = (typeof UNIT_TYPES)[number];

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  patrol: "Patrol",
  rapid_response: "Rapid response",
  motorcycle: "Motorcycle",
  foot: "Foot",
  ambulance_liaison: "Ambulance liaison",
};

export const UNIT_STATUSES = [
  "available",
  "dispatched",
  "en_route",
  "on_scene",
  "busy",
  "offline",
  "unavailable",
] as const;

export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  available: "Available",
  dispatched: "Assigned",
  en_route: "Responding",
  on_scene: "On scene",
  busy: "Busy",
  offline: "Off duty",
  unavailable: "Unavailable",
};

export const ROUTING_STRATEGIES = ["gps_availability", "road_when_configured"] as const;
export type RoutingStrategy = (typeof ROUTING_STRATEGIES)[number];

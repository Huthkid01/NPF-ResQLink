export const INCIDENT_STATUSES = [
  "reported",
  "acknowledged",
  "dispatched",
  "en_route",
  "on_scene",
  "resolved",
  "cancelled",
  "escalated",
] as const;

export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_CATEGORIES = [
  "sos",
  "crime",
  "medical",
  "accident",
  "fire",
  "other",
  "kidnapping",
  "armed_robbery",
  "assault",
  "domestic_violence",
  "suspicious_activity",
  "terrorist_threat",
  "road_emergency",
  "missing_person",
  "medical_emergency",
  "other_security_threat",
] as const;

export const CRIME_CATEGORIES = [
  "kidnapping",
  "armed_robbery",
  "assault",
  "domestic_violence",
  "suspicious_activity",
  "terrorist_threat",
  "missing_person",
  "other_security_threat",
] as const satisfies readonly IncidentCategory[];

export const OTHER_EMERGENCY_CATEGORIES = [
  "road_emergency",
  "fire",
  "medical_emergency",
] as const satisfies readonly IncidentCategory[];

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_SEVERITIES = ["critical", "high", "medium", "low"] as const;

export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  reported: "Reported",
  acknowledged: "Acknowledged",
  dispatched: "Dispatched",
  en_route: "En route",
  on_scene: "On scene",
  resolved: "Resolved",
  cancelled: "Cancelled",
  escalated: "Escalated",
};

export const INCIDENT_CATEGORY_LABELS: Record<IncidentCategory, string> = {
  sos: "Emergency SOS",
  crime: "Crime in progress",
  medical: "Medical",
  accident: "Accident",
  fire: "Fire",
  other: "Other",
  kidnapping: "Kidnapping",
  armed_robbery: "Armed robbery",
  assault: "Assault",
  domestic_violence: "Domestic violence",
  suspicious_activity: "Suspicious activity",
  terrorist_threat: "Terrorist threat",
  road_emergency: "Road emergency",
  missing_person: "Missing person",
  medical_emergency: "Medical emergency",
  other_security_threat: "Other security threat",
};

/** Words shown to the person who reported. Staff screens keep the operational labels. */
export const CITIZEN_STATUS_LABELS: Record<IncidentStatus, string> = {
  reported: "Submitted",
  escalated: "Awaiting Dispatch",
  acknowledged: "Acknowledged",
  dispatched: "Unit Assigned",
  en_route: "Response En Route",
  on_scene: "Officer Arrived",
  resolved: "Resolved",
  cancelled: "Cancelled",
};

export const INCIDENT_SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  reported: ["acknowledged", "cancelled", "escalated"],
  acknowledged: ["dispatched", "cancelled", "escalated"],
  dispatched: ["en_route", "cancelled", "escalated"],
  en_route: ["on_scene", "cancelled"],
  on_scene: ["resolved", "escalated"],
  escalated: ["acknowledged", "dispatched", "cancelled"],
  resolved: [],
  cancelled: [],
};

export function canTransition(from: IncidentStatus, to: IncidentStatus): boolean {
  return INCIDENT_TRANSITIONS[from].includes(to);
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

export function severityForCategory(category: IncidentCategory): IncidentSeverity {
  if (
    category === "crime" ||
    category === "fire" ||
    category === "sos" ||
    category === "kidnapping" ||
    category === "armed_robbery" ||
    category === "terrorist_threat" ||
    category === "medical_emergency"
  ) {
    return "critical";
  }
  if (
    category === "medical" ||
    category === "accident" ||
    category === "assault" ||
    category === "domestic_violence" ||
    category === "road_emergency" ||
    category === "missing_person" ||
    category === "other_security_threat"
  ) {
    return "high";
  }
  return "medium";
}

/** A reporter may raise severity. They cannot lower the category floor. */
export function resolveSeverity(category: IncidentCategory, requested?: IncidentSeverity | null): IncidentSeverity {
  const floor = severityForCategory(category);
  if (!requested) return floor;
  return SEVERITY_RANK[requested] >= SEVERITY_RANK[floor] ? requested : floor;
}

export function severityChoices(category: IncidentCategory): IncidentSeverity[] {
  const floor = SEVERITY_RANK[severityForCategory(category)];
  return INCIDENT_SEVERITIES.filter((item) => SEVERITY_RANK[item] >= floor);
}

export function cancellationAllowed(status: IncidentStatus): boolean {
  return status === "reported" || status === "acknowledged" || status === "escalated";
}

export function referencesMatch(actual: string, typed: string): boolean {
  return actual.trim().toUpperCase() === typed.trim().toUpperCase();
}

export function titleForCategory(category: IncidentCategory): string {
  return INCIDENT_CATEGORY_LABELS[category];
}

/** Statuses the escalation job is allowed to advance. */
export function escalationTarget(status: IncidentStatus): IncidentStatus | null {
  if (status === "reported" || status === "acknowledged") return "escalated";
  return null;
}

export function escalationNote(status: IncidentStatus): string | null {
  if (status === "reported") return "Escalated because the report was not acknowledged before the deadline.";
  if (status === "acknowledged") return "Escalated because no unit was assigned before the deadline.";
  return null;
}

export const OFFICER_STATUS_TARGETS: readonly IncidentStatus[] = [
  "en_route",
  "on_scene",
  "resolved",
];

export const ACTIVE_INCIDENT_STATUSES = [
  "reported",
  "acknowledged",
  "dispatched",
  "en_route",
  "on_scene",
  "escalated",
] as const satisfies readonly IncidentStatus[];

export const ASSIGNABLE_INCIDENT_STATUSES = ["reported", "acknowledged", "escalated"] as const satisfies readonly IncidentStatus[];

export const ASSIGNED_INCIDENT_STATUSES = ["dispatched", "en_route", "on_scene"] as const satisfies readonly IncidentStatus[];

export function isUnacknowledgedIncident(status: IncidentStatus, acknowledgedAt: string | Date | null): boolean {
  return acknowledgedAt == null && (status === "reported" || status === "escalated");
}

export function isAssignedIncident(status: IncidentStatus): boolean {
  return (ASSIGNED_INCIDENT_STATUSES as readonly IncidentStatus[]).includes(status);
}

export function isIncidentStatus(value: string): value is IncidentStatus {
  return (INCIDENT_STATUSES as readonly string[]).includes(value);
}

export function isIncidentCategory(value: string): value is IncidentCategory {
  return (INCIDENT_CATEGORIES as readonly string[]).includes(value);
}

import type { IncidentCategory, IncidentSeverity, IncidentStatus } from "@resqlink/shared";

export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export const STATUS_DOT: Record<IncidentStatus, string> = {
  reported: "bg-danger",
  acknowledged: "bg-blue",
  dispatched: "bg-warn",
  en_route: "bg-warn",
  on_scene: "bg-navy-700",
  resolved: "bg-ok",
  cancelled: "bg-muted",
  escalated: "bg-danger",
};

export const SEVERITY_DOT: Record<IncidentSeverity, string> = {
  critical: "bg-danger",
  high: "bg-warn",
  medium: "bg-blue",
  low: "bg-muted",
};

export const CATEGORY_COLOR: Record<IncidentCategory, string> = {
  sos: "#C40000",
  crime: "#C40000",
  medical: "#0D1857",
  accident: "#8A5A00",
  fire: "#C40000",
  other: "#5C6B7E",
  kidnapping: "#C40000",
  armed_robbery: "#C40000",
  assault: "#C40000",
  domestic_violence: "#C40000",
  suspicious_activity: "#8A5A00",
  terrorist_threat: "#C40000",
  road_emergency: "#8A5A00",
  missing_person: "#0D1857",
  medical_emergency: "#0D1857",
  other_security_threat: "#5C6B7E",
};

import { cancellationAllowed, referencesMatch, type IncidentStatus } from "./incidents.js";

export const LOCATION_MIN_INTERVAL_MS = 15_000;

export type LocationAccess = "unknown" | "requesting" | "granted" | "denied" | "unavailable" | "timeout";

export type CapturedPosition = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  recordedAt: string;
  source: "gps" | "pin";
};

export type StoredAttempt = {
  clientRequestId: string;
  reference: string | null;
  trackingToken: string | null;
  silent: boolean;
};

/** Browser GeolocationPositionError codes: 1 denied, 2 unavailable, 3 timeout. */
export function interpretGeolocationError(code: number | undefined): Exclude<LocationAccess, "unknown" | "requesting" | "granted"> {
  if (code === 1) return "denied";
  if (code === 3) return "timeout";
  return "unavailable";
}

export function positionFromGps(reading: {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  timestamp?: number;
}): CapturedPosition | null {
  if (!Number.isFinite(reading.latitude) || !Number.isFinite(reading.longitude)) return null;
  if (reading.latitude < -90 || reading.latitude > 90 || reading.longitude < -180 || reading.longitude > 180) return null;
  const accuracy = reading.accuracy != null && Number.isFinite(reading.accuracy) && reading.accuracy > 0 ? reading.accuracy : undefined;
  return {
    latitude: reading.latitude,
    longitude: reading.longitude,
    accuracyMeters: accuracy,
    recordedAt: new Date(reading.timestamp && Number.isFinite(reading.timestamp) ? reading.timestamp : Date.now()).toISOString(),
    source: "gps",
  };
}

export function locationStatusText(access: LocationAccess, position: CapturedPosition | null): string {
  if (position?.source === "pin") return "A map pin is set. This is not a GPS reading.";
  if (position?.source === "gps") {
    const accuracy = position.accuracyMeters != null ? ` Accuracy about ${Math.round(position.accuracyMeters)} metres.` : "";
    return `GPS position captured.${accuracy}`;
  }
  if (access === "granted") return "Location access is allowed. A report can request a GPS fix.";
  if (access === "requesting") return "Waiting for the browser location prompt.";
  if (access === "denied") return "Location permission was denied. GPS was not captured.";
  if (access === "timeout") return "The browser did not return a GPS fix in time.";
  if (access === "unavailable") return "This browser could not read a GPS position.";
  return "Location has not been requested yet.";
}

export function shouldShareLocation(
  previous: { at: number } | null,
  nextAt: number,
  minIntervalMs = LOCATION_MIN_INTERVAL_MS,
): boolean {
  if (!previous) return true;
  return nextAt - previous.at >= minIntervalMs;
}

export function submissionFailure(status: number | null): { received: false; message: string } {
  if (status === 503) {
    return {
      received: false,
      message: "The alert was not accepted. No station confirmed this report.",
    };
  }
  if (status == null || status === 0 || status >= 500) {
    return {
      received: false,
      message: "The alert was not confirmed. The network failed before this service accepted it. Retry the same attempt. Do not assume a station received it.",
    };
  }
  return {
    received: false,
    message: "The alert was not accepted. Check the phone number and location, then try again.",
  };
}

export function beginAttempt(existing: StoredAttempt | null, silent: boolean): StoredAttempt {
  if (existing && !existing.reference) return { ...existing, silent };
  return {
    clientRequestId: crypto.randomUUID(),
    reference: null,
    trackingToken: null,
    silent,
  };
}

export function isConfirmedAttempt(attempt: StoredAttempt | null): attempt is StoredAttempt & { reference: string; trackingToken: string } {
  return Boolean(attempt?.reference && attempt.trackingToken);
}

export function citizenMayCancel(status: IncidentStatus, actualReference: string, typedReference: string): boolean {
  return cancellationAllowed(status) && referencesMatch(actualReference, typedReference) && typedReference.trim().length > 0;
}

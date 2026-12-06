import { distanceMeters } from "./geo.js";

export type TravelPoint = { latitude: number; longitude: number };

export type TravelEstimate = { meters: number; source: "gps" | "road" };

/** A travel estimate can later come from a road network. GPS is the initial estimator. */
export type TravelEstimator = {
  id: "gps" | "road";
  estimate(from: TravelPoint, to: TravelPoint): TravelEstimate | null;
};

export const gpsTravelEstimator: TravelEstimator = {
  id: "gps",
  estimate(from, to) {
    if (!Number.isFinite(from.latitude) || !Number.isFinite(to.latitude)) return null;
    return { meters: distanceMeters(from, to), source: "gps" };
  },
};

export function estimatorForStrategy(strategy: string, road: TravelEstimator | null = null): TravelEstimator {
  if (strategy === "road_when_configured" && road) return road;
  return gpsTravelEstimator;
}

export type DispatchCandidate = {
  id: string;
  callSign: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  stationId: string;
  stationStatus: "active" | "inactive";
  stationLatitude: number;
  stationLongitude: number;
  jurisdictionRadiusMeters: number;
  simulated: boolean;
};

export type DispatchTarget = {
  latitude: number;
  longitude: number;
  stationId: string | null;
  currentUnitId: string | null;
  mode: "primary" | "backup";
};

export type DispatchRanking = {
  id: string;
  callSign: string;
  eligible: boolean;
  reason: string;
  score: number | null;
  travel: TravelEstimate | null;
  simulated: boolean;
};

function coversStation(candidate: DispatchCandidate, target: DispatchTarget): boolean {
  const meters = distanceMeters(
    { latitude: candidate.stationLatitude, longitude: candidate.stationLongitude },
    target,
  );
  return meters <= candidate.jurisdictionRadiusMeters;
}

export function rankDispatchCandidates(
  candidates: DispatchCandidate[],
  target: DispatchTarget,
  estimator: TravelEstimator = gpsTravelEstimator,
): DispatchRanking[] {
  return candidates
    .map((candidate) => rankOne(candidate, target, estimator))
    .sort((left, right) => {
      if (left.eligible !== right.eligible) return left.eligible ? -1 : 1;
      return (left.score ?? Number.POSITIVE_INFINITY) - (right.score ?? Number.POSITIVE_INFINITY);
    });
}

function rankOne(candidate: DispatchCandidate, target: DispatchTarget, estimator: TravelEstimator): DispatchRanking {
  const base = { id: candidate.id, callSign: candidate.callSign, simulated: candidate.simulated };
  if (candidate.stationStatus !== "active") {
    return { ...base, eligible: false, reason: "Station is inactive.", score: null, travel: null };
  }
  if (candidate.status !== "available") {
    return { ...base, eligible: false, reason: "Unit is not available.", score: null, travel: null };
  }
  if (target.currentUnitId && candidate.id === target.currentUnitId) {
    return { ...base, eligible: false, reason: "Unit is already the primary unit.", score: null, travel: null };
  }
  if (candidate.latitude == null || candidate.longitude == null) {
    return { ...base, eligible: false, reason: "Unit has no shared location.", score: null, travel: null };
  }
  const inJurisdiction = target.stationId
    ? candidate.stationId === target.stationId
    : coversStation(candidate, target);
  if (target.mode === "primary" && !inJurisdiction) {
    return { ...base, eligible: false, reason: "Outside the station jurisdiction.", score: null, travel: null };
  }
  const travel = estimator.estimate(
    { latitude: candidate.latitude, longitude: candidate.longitude },
    target,
  );
  if (!travel) {
    return { ...base, eligible: false, reason: "No travel estimate is available.", score: null, travel: null };
  }
  const backupPenalty = target.mode === "backup" && target.stationId && candidate.stationId !== target.stationId ? 5_000 : 0;
  return {
    ...base,
    eligible: true,
    reason: travel.source === "road" ? "Ranked by road estimate and availability." : "Ranked by GPS estimate, jurisdiction, and availability.",
    score: Math.round(travel.meters + backupPenalty),
    travel,
  };
}

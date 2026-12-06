export type RoadRoute = {
  distanceMeters: number;
  timeSeconds: number;
  positions: Array<[number, number]>;
};

function pushLine(target: Array<[number, number]>, line: unknown) {
  if (!Array.isArray(line)) return;
  for (const pair of line) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const longitude = pair[0];
    const latitude = pair[1];
    if (typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      target.push([latitude, longitude]);
    }
  }
}

function thin(positions: Array<[number, number]>, max = 400) {
  if (positions.length <= max) return positions;
  const step = Math.ceil(positions.length / max);
  const kept = positions.filter((_, index) => index % step === 0);
  const last = positions[positions.length - 1];
  if (last && kept[kept.length - 1] !== last) kept.push(last);
  return kept;
}

export function routeFromGeoapify(body: unknown): RoadRoute | null {
  if (!body || typeof body !== "object" || !("features" in body) || !Array.isArray(body.features)) return null;
  const feature = body.features[0];
  if (!feature || typeof feature !== "object") return null;
  const properties = "properties" in feature && feature.properties && typeof feature.properties === "object" ? feature.properties : null;
  const geometry = "geometry" in feature && feature.geometry && typeof feature.geometry === "object" ? feature.geometry : null;
  if (!properties || !geometry || !("coordinates" in geometry) || !("type" in geometry)) return null;
  const distanceMeters = "distance" in properties && typeof properties.distance === "number" ? properties.distance : null;
  const timeSeconds = "time" in properties && typeof properties.time === "number" ? properties.time : null;
  if (distanceMeters == null || timeSeconds == null) return null;
  const positions: Array<[number, number]> = [];
  if (geometry.type === "LineString") pushLine(positions, geometry.coordinates);
  if (geometry.type === "MultiLineString" && Array.isArray(geometry.coordinates)) {
    for (const line of geometry.coordinates) pushLine(positions, line);
  }
  if (positions.length < 2) return null;
  return { distanceMeters, timeSeconds, positions: thin(positions) };
}

export async function driveRoute(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  apiKey: string,
): Promise<RoadRoute | null> {
  const url = new URL("https://api.geoapify.com/v1/routing");
  url.searchParams.set("waypoints", `${from.latitude},${from.longitude}|${to.latitude},${to.longitude}`);
  url.searchParams.set("mode", "drive");
  url.searchParams.set("apiKey", apiKey);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  return routeFromGeoapify(await response.json());
}

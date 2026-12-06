export type ReverseAddress = {
  formatted: string;
  distanceMeters: number | null;
  resultType: string | null;
};

export function addressFromGeoapify(body: unknown): ReverseAddress | null {
  if (!body || typeof body !== "object" || !("results" in body) || !Array.isArray(body.results)) return null;
  const row = body.results[0];
  if (!row || typeof row !== "object") return null;
  const formatted = "formatted" in row && typeof row.formatted === "string" ? row.formatted.trim() : "";
  if (!formatted) return null;
  const distanceMeters = "distance" in row && typeof row.distance === "number" && Number.isFinite(row.distance) ? row.distance : null;
  const resultType = "result_type" in row && typeof row.result_type === "string" ? row.result_type : null;
  return { formatted, distanceMeters, resultType };
}

export async function reverseGeocode(latitude: number, longitude: number, apiKey: string): Promise<ReverseAddress | null> {
  const url = new URL("https://api.geoapify.com/v1/geocode/reverse");
  url.searchParams.set("lat", String(latitude));
  url.searchParams.set("lon", String(longitude));
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", apiKey);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  return addressFromGeoapify(await response.json());
}

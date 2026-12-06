export function mapCenter(
  points: Array<{ lat: number; lng: number } | null | undefined>,
  fallback: [number, number] | null = null,
): [number, number] | null {
  for (const point of points) {
    if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) return [point.lat, point.lng];
  }
  return fallback;
}

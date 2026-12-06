import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const EMPTY_ROUTES: Array<{ positions: [number, number][] }> = [];

export const OPS_LEGEND = [
  { color: "#C40000", label: "Emergency" },
  { color: "#0D1857", label: "Station" },
  { color: "#1E3178", label: "Unit" },
];

export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
  radius?: number;
  accuracyMeters?: number | null;
};

export function OpsMap({
  center,
  points,
  onSelect,
  onPick,
  height = 420,
  legend,
  routes,
  bare = false,
  padBottom = 24,
}: {
  center: [number, number];
  points: MapPoint[];
  onSelect?: (id: string) => void;
  onPick?: (latitude: number, longitude: number) => void;
  height?: number | string;
  legend?: Array<{ color: string; label: string }>;
  routes?: Array<{ positions: [number, number][] }>;
  bare?: boolean;
  padBottom?: number;
}) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const selectRef = useRef(onSelect);
  const pickRef = useRef(onPick);
  const centerRef = useRef(center);
  const routeList = routes ?? EMPTY_ROUTES;
  const routesRef = useRef(routeList);
  const padRef = useRef(padBottom);
  selectRef.current = onSelect;
  pickRef.current = onPick;
  centerRef.current = center;
  routesRef.current = routeList;
  padRef.current = padBottom;

  useEffect(() => {
    if (!nodeRef.current || mapRef.current) return;
    const map = L.map(nodeRef.current, { zoomControl: true }).setView(centerRef.current, 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("click", (event) => pickRef.current?.(event.latlng.lat, event.latlng.lng));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const routeKey = (routesRef.current ?? []).map((route) => route.positions.map((pair) => pair.join(",")).join(";")).join("|");
    for (const route of routesRef.current ?? []) {
      if (route.positions.length < 2) continue;
      L.polyline(route.positions, { color: "#0D1857", weight: 3, dashArray: "6 6" }).addTo(layer);
    }
    const signature = `${points.map((point) => point.id).join("|")}::${routeKey}::${padRef.current}`;
    for (const point of points) {
      if (point.accuracyMeters && point.accuracyMeters > 0) {
        L.circle([point.lat, point.lng], {
          radius: point.accuracyMeters,
          color: point.color,
          weight: 1,
          fillColor: point.color,
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(layer);
      }
      const marker = L.circleMarker([point.lat, point.lng], {
        radius: point.radius ?? 7,
        color: "#ffffff",
        weight: 1,
        fillColor: point.color,
        fillOpacity: 1,
      });
      marker.bindTooltip(point.label, { direction: "top", opacity: 1 });
      marker.on("click", () => selectRef.current?.(point.id));
      marker.addTo(layer);
    }
    const previous = map.getContainer().dataset.points;
    const bounds = [
      ...points.map((point) => [point.lat, point.lng] as [number, number]),
      ...(routesRef.current ?? []).flatMap((route) => route.positions),
    ];
    map.invalidateSize({ animate: false });
    if (bounds.length > 0 && previous !== signature) {
      const focus = () => {
        map.invalidateSize({ animate: false });
        if (map.getSize().y < 40) return;
        const only = bounds[0];
        if (bounds.length === 1 && only) {
          map.setView(only, 15, { animate: false });
          const shift = Math.min(padRef.current, map.getSize().y * 0.22);
          if (shift > 24) map.panBy([0, shift], { animate: false });
        } else {
          map.fitBounds(L.latLngBounds(bounds), {
            paddingTopLeft: [28, 28],
            paddingBottomRight: [28, padRef.current],
            maxZoom: 15,
            animate: false,
          });
        }
        map.getContainer().dataset.zoom = String(map.getZoom());
      };
      focus();
      requestAnimationFrame(focus);
      map.whenReady(focus);
      map.getContainer().dataset.points = signature;
    } else if (points.length === 0) {
      map.setView(centerRef.current, 11, { animate: false });
    }
  }, [points, routeList]);

  return (
    <div className={bare ? "relative h-full w-full" : "relative h-full w-full border border-line"} style={bare ? { height: "100%" } : { height, minHeight: typeof height === "number" ? undefined : 360 }}>
      <div ref={nodeRef} className="h-full w-full" />
      {legend && legend.length > 0 ? (
        <ul className="absolute bottom-6 left-2 z-[400] border border-line bg-white px-2 py-1 text-xs text-ink">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-2 py-0.5">
              <span className="inline-block h-2 w-2" style={{ background: item.color }} />
              {item.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

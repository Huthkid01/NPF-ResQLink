import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { INCIDENT_CATEGORY_LABELS, UNIT_STATUS_LABELS, type UnitStatus } from "@resqlink/shared";
import { Car, CheckCircle2, Radio, Siren } from "lucide-react";
import { ApiError, api } from "../../lib/api";
import { can, useAuthStore } from "../../lib/auth-store";
import { CATEGORY_COLOR, formatWhen } from "../../lib/format";
import type { DispatchSummary, Incident, StationRecord, UnitRecord } from "../../lib/types";
import { OPS_LEGEND, OpsMap } from "../../components/map/OpsMap";
import { EmptyLine, ErrorLine, LoadingLine } from "../../components/ui";
import { mapCenter } from "../../lib/map-center";
import { OfficerDesk } from "./OfficerDesk";

export function CommandDesk({ office = "command" }: { office?: "police" | "command" }) {
  const user = useAuthStore((state) => state.user);
  const summary = useQuery({
    queryKey: ["dispatch-summary"],
    queryFn: () => api<{ data: DispatchSummary }>("/api/v1/dispatch/summary"),
    refetchInterval: 15_000,
  });
  const incidents = useQuery({
    queryKey: ["incidents", "desk-map"],
    queryFn: () => api<{ data: Incident[] }>("/api/v1/incidents?limit=50&sort=createdAt&order=desc"),
    refetchInterval: 15_000,
  });
  const units = useQuery({
    queryKey: ["units"],
    queryFn: () => api<{ data: UnitRecord[] }>("/api/v1/units"),
    enabled: can(user, "units:read"),
  });
  const stations = useQuery({
    queryKey: ["stations"],
    queryFn: () => api<{ data: StationRecord[] }>("/api/v1/stations?limit=100"),
    enabled: can(user, "stations:read"),
  });
  const counts = summary.data?.data;
  const active = useMemo(
    () => (incidents.data?.data ?? []).filter((row) => !["resolved", "cancelled"].includes(row.status)),
    [incidents.data],
  );
  const points = useMemo(() => [
    ...active.map((row) => ({
      id: row.id,
      lat: row.lastLatitude ?? row.latitude,
      lng: row.lastLongitude ?? row.longitude,
      color: row.severity === "critical" ? "#C40000" : CATEGORY_COLOR[row.category],
      label: `${row.reference} · ${row.severity} · ${row.status}`,
      radius: 8,
      accuracyMeters: row.lastAccuracyMeters ?? row.accuracyMeters,
    })),
    ...(stations.data?.data ?? []).map((station) => ({
      id: `station-${station.id}`,
      lat: station.latitude,
      lng: station.longitude,
      color: "#0D1857",
      label: station.isSimulated ? `Demo station · ${station.code} · ${station.name}` : `${station.code} · ${station.name}`,
      radius: 5,
    })),
    ...(units.data?.data ?? [])
      .filter((unit) => unit.latitude != null && unit.longitude != null && unit.status !== "offline" && unit.status !== "unavailable")
      .map((unit) => ({
        id: `unit-${unit.id}`,
        lat: unit.latitude as number,
        lng: unit.longitude as number,
        color: "#1E3178",
        label: `${unit.isSimulated ? "Demo unit · " : ""}${unit.callSign} · ${unit.status}`,
        radius: 6,
      })),
  ], [active, stations.data, units.data]);

  const stationPoint = stations.data?.data.find((station) => Number.isFinite(station.latitude) && Number.isFinite(station.longitude));
  const center = mapCenter(
    active.map((row) => ({ lat: row.lastLatitude ?? row.latitude, lng: row.lastLongitude ?? row.longitude })),
    stationPoint ? [stationPoint.latitude, stationPoint.longitude] : null,
  );

  const cards = counts ? [
    { label: "Active alerts", value: counts.active, hint: "Open reports in your scope", icon: Siren, tone: "text-danger" },
    { label: "Assigned", value: counts.assigned, hint: "Reports with a unit", icon: Car, tone: "text-blue" },
    { label: "Resolved, 24h", value: counts.resolvedLast24h, hint: "Not a calendar-day total", icon: CheckCircle2, tone: "text-ok" },
    { label: "Units available", value: counts.unitsAvailable, hint: `${counts.unitsOnDuty} on duty`, icon: Radio, tone: "text-navy-700" },
  ] : [];
  const recent = [
    ...active.map((row) => ({ id: row.id, category: row.category, place: row.station?.name ?? row.addressText ?? "Location stored", when: row.createdAt, simulated: row.isSimulated, open: true })),
    ...(counts?.recentResolved ?? []).map((row) => ({ id: row.id, category: row.category, place: row.station?.name ?? "Resolved", when: row.resolvedAt, simulated: false, open: false })),
  ].slice(0, 6);

  return (
    <div className="space-y-4 p-4">
      <div>
        <h2 className="text-xl font-semibold text-ink">{office === "police" ? "Police Office" : "Command Control Center"}</h2>
        <p className="text-sm text-muted">
          {office === "police"
            ? "Officers, dispatchers, and response units. Counts and the map follow your assignment scope."
            : "One command desk for stations, units, users, and incoming reports."}
        </p>
      </div>
      {summary.isLoading ? <LoadingLine>Loading command figures…</LoadingLine> : null}
      {summary.isError ? (
        <ErrorLine error={summary.error} onRetry={() => void summary.refetch()}>
          {summary.error instanceof ApiError ? summary.error.message : "Command figures could not be loaded."}
        </ErrorLine>
      ) : null}
      {office === "police" && user?.role === "officer" ? <OfficerDesk embedded /> : null}
      {cards.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {cards.map((card) => (
            <Link key={card.label} to="/app/incidents" className="flex items-center gap-3 border border-line bg-white px-3 py-3">
              <card.icon className={card.tone} size={22} strokeWidth={1.75} />
              <span>
                <span className="block text-xl font-semibold leading-6 text-ink">{card.value}</span>
                <span className="block text-xs text-ink">{card.label}</span>
                <span className="block text-[11px] text-muted">{card.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted">Counts come from stored records. Simulated reports are included and labelled in the list. Unacknowledged: {counts?.unacknowledged ?? "—"}.</p>
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h3 className="text-sm font-semibold">Live Emergency Map</h3>
            <Link className="text-xs text-blue" to="/app/map">View full map</Link>
          </div>
          {center ? <OpsMap height={420} center={center} points={points} legend={OPS_LEGEND} /> : <EmptyLine>No incident or station coordinates are available to plot.</EmptyLine>}
        </section>
        <section className="border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h3 className="text-sm font-semibold">Recent Alerts</h3>
            <Link className="text-xs text-blue" to="/app/incidents">View all</Link>
          </div>
          <ul>
            {recent.map((row) => (
              <li key={row.id} className="border-b border-line px-3 py-2 last:border-b-0">
                <Link className="text-sm font-medium text-ink" to={`/app/incidents?incident=${row.id}`}>
                  {INCIDENT_CATEGORY_LABELS[row.category]}
                </Link>
                <p className="text-xs text-muted">
                  {row.place} · {formatWhen(row.when)}
                  {row.simulated ? " · Simulated" : ""}
                  {row.open ? "" : " · Resolved"}
                </p>
              </li>
            ))}
            {recent.length === 0 ? <li className="px-3 py-3 text-sm text-muted">No active emergencies.</li> : null}
          </ul>
        </section>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h3 className="text-sm font-semibold">Police Stations</h3>
            <Link className="text-xs text-blue" to="/app/stations">View all</Link>
          </div>
          <ul>
            {(stations.data?.data ?? []).slice(0, 3).map((station) => {
              const officers = (units.data?.data ?? []).filter((unit) => unit.stationId === station.id).reduce((sum, unit) => sum + (unit.officers?.length ?? 0), 0);
              return (
                <li key={station.id} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-b-0">
                  <div>
                    <p className="text-sm font-medium text-ink">{station.name}</p>
                    <p className="text-xs text-muted">{station.code}{station.isSimulated ? " · Demo station" : ""} · {officers} officer{officers === 1 ? "" : "s"} on record</p>
                  </div>
                  <Link className="text-xs text-blue" to="/app/stations">Open</Link>
                </li>
              );
            })}
            {(stations.data?.data.length ?? 0) === 0 ? <li className="px-3 py-3 text-sm text-muted">No stations in this scope.</li> : null}
          </ul>
        </section>
        <section className="border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h3 className="text-sm font-semibold">Response Units</h3>
            <Link className="text-xs text-blue" to="/app/units">View all</Link>
          </div>
          <ul>
            {(units.data?.data ?? []).slice(0, 3).map((unit) => (
              <li key={unit.id} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-b-0">
                <div>
                  <p className="text-sm font-medium text-ink">{unit.callSign}</p>
                  <p className="text-xs text-muted">{UNIT_STATUS_LABELS[unit.status as UnitStatus] ?? unit.status}{unit.isSimulated ? " · Demo unit" : ""} · {unit.station.name}</p>
                </div>
                <Link className="text-xs text-blue" to="/app/units">Open</Link>
              </li>
            ))}
            {can(user, "units:read") && (units.data?.data.length ?? 0) === 0 ? <li className="px-3 py-3 text-sm text-muted">No units in this scope.</li> : null}
            {!can(user, "units:read") ? <li className="px-3 py-3 text-sm text-muted">Unit records are outside this role.</li> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TRANSITIONS,
  OFFICER_STATUS_TARGETS,
  distanceMeters,
  type IncidentStatus,
} from "@resqlink/shared";
import { ApiError, api } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";
import { formatWhen } from "../../lib/format";
import type { Incident, UnitRecord } from "../../lib/types";
import { OpsMap } from "../../components/map/OpsMap";
import { Button, EmptyLine, ErrorLine, LoadingLine } from "../../components/ui";

const ACTION_LABELS: Partial<Record<IncidentStatus, string>> = {
  en_route: "Mark en route",
  on_scene: "Mark on scene",
  resolved: "Resolve",
};

export function OfficerDesk({ embedded = false }: { embedded?: boolean }) {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const incidents = useQuery({
    queryKey: ["incidents", "officer"],
    queryFn: () => api<{ data: Incident[] }>("/api/v1/incidents?limit=20&sort=createdAt&order=desc"),
    refetchInterval: 15_000,
  });
  const units = useQuery({
    queryKey: ["units"],
    queryFn: () => api<{ data: UnitRecord[] }>("/api/v1/units"),
  });
  const rows = incidents.data?.data ?? [];
  const active = rows.filter((row) => !["resolved", "cancelled"].includes(row.status));
  const current = rows.find((row) => row.id === selectedId) ?? active[0] ?? rows[0] ?? null;
  const detail = useQuery({
    queryKey: ["incident", current?.id],
    queryFn: () => api<{ data: Incident }>(`/api/v1/incidents/${current?.id}`),
    enabled: Boolean(current?.id),
  });
  const incident = detail.data?.data ?? current;
  const unit = (units.data?.data ?? []).find((item) => item.id === user?.unitId) ?? null;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["incidents"] });
    await queryClient.invalidateQueries({ queryKey: ["incident"] });
    await queryClient.invalidateQueries({ queryKey: ["units"] });
    await queryClient.invalidateQueries({ queryKey: ["dispatch-summary"] });
  };
  const changeStatus = useMutation({
    mutationFn: (status: IncidentStatus) => api(`/api/v1/incidents/${incident?.id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
    onSuccess: refresh,
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Status update failed."),
  });

  const liveLat = incident ? incident.lastLatitude ?? incident.latitude : null;
  const liveLng = incident ? incident.lastLongitude ?? incident.longitude : null;
  const fromLat = unit?.latitude;
  const fromLng = unit?.longitude;
  const road = useQuery({
    queryKey: ["road-route", fromLat, fromLng, liveLat, liveLng],
    enabled: fromLat != null && fromLng != null && liveLat != null && liveLng != null,
    retry: false,
    staleTime: 60_000,
    queryFn: () => api<{ data: { distanceMeters: number; timeSeconds: number; positions: Array<[number, number]> } }>(
      `/api/v1/routes/drive?fromLatitude=${fromLat}&fromLongitude=${fromLng}&toLatitude=${liveLat}&toLongitude=${liveLng}`,
    ),
  });
  const routes = useMemo(() => {
    const line = road.data?.data.positions;
    if (line && line.length > 1) return [{ positions: line }];
    if (fromLat == null || fromLng == null || liveLat == null || liveLng == null) return [];
    return [{ positions: [[fromLat, fromLng], [liveLat, liveLng]] as [number, number][] }];
  }, [road.data, fromLat, fromLng, liveLat, liveLng]);
  const meters = useMemo(() => {
    if (!incident || liveLat == null || liveLng == null || unit?.latitude == null || unit.longitude == null) return null;
    return distanceMeters({ latitude: unit.latitude, longitude: unit.longitude }, { latitude: liveLat, longitude: liveLng });
  }, [incident, liveLat, liveLng, unit]);

  function shareLocation() {
    if (!user?.unitId || !navigator.geolocation) {
      setLocationNote(user?.unitId ? "This browser cannot provide a location." : "This account has no response unit.");
      return;
    }
    setLocationNote("Waiting for GPS…");
    navigator.geolocation.getCurrentPosition(
      (reading) => {
        void api(`/api/v1/units/${user.unitId}/location`, {
          method: "POST",
          body: JSON.stringify({
            latitude: reading.coords.latitude,
            longitude: reading.coords.longitude,
            accuracyMeters: reading.coords.accuracy,
            recordedAt: new Date(reading.timestamp).toISOString(),
          }),
        }).then(async () => {
          setLocationNote("Location saved for your unit.");
          await refresh();
        }).catch((reason) => {
          setLocationNote(reason instanceof ApiError ? reason.message : "That location was not saved.");
        });
      },
      () => setLocationNote("GPS was not captured. The unit location was not changed."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  if (incidents.isLoading) return <LoadingLine>Loading assigned incidents…</LoadingLine>;
  if (incidents.isError) {
    return (
      <ErrorLine error={incidents.error} onRetry={() => void incidents.refetch()}>
        {incidents.error instanceof ApiError ? incidents.error.message : "Assigned incidents could not be loaded."}
      </ErrorLine>
    );
  }
  if (!incident || liveLat == null || liveLng == null) return <EmptyLine>No incident is assigned to you.</EmptyLine>;

  const owns = incident.assignments.some((assignment) => assignment.officer?.id === user?.id || (user?.unitId != null && assignment.unit.id === user.unitId));
  const transitions = INCIDENT_TRANSITIONS[incident.status];
  const directions = unit?.latitude != null && unit.longitude != null
    ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${unit.latitude},${unit.longitude};${liveLat},${liveLng}`
    : `https://www.openstreetmap.org/?mlat=${liveLat}&mlon=${liveLng}#map=16/${liveLat}/${liveLng}`;
  const points = [
    { id: incident.id, lat: liveLat, lng: liveLng, color: "#C40000", label: `${incident.reference} · ${INCIDENT_CATEGORY_LABELS[incident.category]}`, radius: 8 },
    ...(unit?.latitude != null && unit.longitude != null
      ? [{ id: unit.id, lat: unit.latitude, lng: unit.longitude, color: "#0D1857", label: `${unit.isSimulated ? "Demo unit · " : ""}${unit.callSign}`, radius: 7 }]
      : []),
  ];

  return (
    <div className={embedded ? "space-y-4" : "space-y-4 p-4"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Your assignment</h2>
          <p className="text-sm text-muted">Reports assigned to you or your unit. Simulated records stay labelled.</p>
        </div>
        <span className="border border-line bg-white px-2 py-1 text-xs font-medium text-ink">{INCIDENT_STATUS_LABELS[incident.status]}</span>
      </div>
      {active.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {active.map((row) => (
            <button key={row.id} type="button" className={`h-8 border px-2 text-xs ${row.id === incident.id ? "border-blue bg-selected text-ink" : "border-line bg-white"}`} onClick={() => setSelectedId(row.id)}>
              {row.reference}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-3 xl:grid-cols-[320px_minmax(0,1fr)]">
        <section className="border border-line bg-white p-4">
          <p className="text-lg font-semibold text-ink">{INCIDENT_CATEGORY_LABELS[incident.category]}</p>
          <p className="text-xs text-muted">{incident.reference}{incident.isSimulated ? " · Simulated" : ""}</p>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted">Location</dt>
              <dd>{incident.addressText || `${liveLat.toFixed(5)}, ${liveLng.toFixed(5)}`}</dd>
              <dd className="text-xs text-muted">{incident.station?.name ?? "Station not assigned"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Reported</dt>
              <dd>{formatWhen(incident.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Reporter</dt>
              <dd>{incident.anonymous ? "Anonymous" : incident.reporterPhone}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Distance</dt>
              <dd>
                {road.data?.data
                  ? `${(road.data.data.distanceMeters / 1000).toFixed(1)} km by road. About ${Math.max(1, Math.round(road.data.data.timeSeconds / 60))} min without live traffic. The destination is the report GPS point.`
                  : meters == null
                    ? "Unit location has not been reported."
                    : `${(meters / 1000).toFixed(1)} km straight line. The destination is the report GPS point.`}
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {owns ? transitions.filter((status) => OFFICER_STATUS_TARGETS.includes(status)).map((status) => (
              <Button key={status} type="button" variant="primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate(status)}>
                {ACTION_LABELS[status] ?? INCIDENT_STATUS_LABELS[status]}
              </Button>
            )) : <p className="text-sm text-muted">Status changes stay with the assigned officer or unit.</p>}
          </div>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <a className="mt-4 inline-flex h-10 w-full items-center justify-center bg-navy-900 px-3 text-sm font-medium text-white" href={directions} target="_blank" rel="noreferrer">
            Navigate to location
          </a>
          <p className="mt-2 text-xs text-muted">
            {road.data?.data
              ? "The line on this map is the Geoapify driving route to the report GPS point. It does not include live traffic. Directions open to that same point."
              : "Directions open to the report GPS point. The line stays straight until the Geoapify key is set on the server."}
          </p>
          <Button type="button" className="mt-3" onClick={shareLocation}>Update unit location</Button>
          {locationNote ? <p className="mt-2 text-xs text-muted">{locationNote}</p> : null}
          <p className="mt-3 text-xs">
            <Link className="text-blue" to={`/app/incidents?incident=${incident.id}`}>Open the full incident record</Link>
          </p>
        </section>
        <section className="border border-line bg-white">
          <OpsMap height={420} center={[liveLat, liveLng]} points={points} routes={routes} />
        </section>
      </div>
      <section className="border border-line bg-white">
        <h3 className="border-b border-line px-4 py-2 text-sm font-semibold">Incident Timeline</h3>
        <ol className="px-4 py-3">
          {(incident.statusHistory ?? []).length === 0 ? <li className="text-sm text-muted">No status changes yet.</li> : null}
          {(incident.statusHistory ?? []).map((entry) => (
            <li key={entry.id} className="border-l border-line py-2 pl-3">
              <p className="text-sm text-ink">
                {entry.fromStatus ? INCIDENT_STATUS_LABELS[entry.fromStatus as IncidentStatus] : "Opened"} → {INCIDENT_STATUS_LABELS[entry.toStatus as IncidentStatus]}
              </p>
              <p className="text-xs text-muted">{formatWhen(entry.createdAt)}{entry.note ? ` · ${entry.note}` : ""}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

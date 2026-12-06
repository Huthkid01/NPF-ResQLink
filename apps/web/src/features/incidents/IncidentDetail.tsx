import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TRANSITIONS,
  OFFICER_STATUS_TARGETS,
  distanceMeters,
  type IncidentStatus,
} from "@resqlink/shared";
import { ApiError, api } from "../../lib/api";
import { can, useAuthStore } from "../../lib/auth-store";
import { CATEGORY_COLOR, formatWhen } from "../../lib/format";
import type { Incident, StationRecord, UnitRecord } from "../../lib/types";
import { OpsMap } from "../../components/map/OpsMap";
import { Button, Field, LoadingLine, Select, SeverityMark, StatusMark, TextArea } from "../../components/ui";

const ACTION_LABELS: Partial<Record<IncidentStatus, string>> = {
  acknowledged: "Acknowledge",
  escalated: "Escalate",
  en_route: "Mark en route",
  on_scene: "Mark on scene",
  resolved: "Resolve",
  cancelled: "Cancel incident",
};

export function IncidentDetail({ incidentId }: { incidentId: string }) {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["incident", incidentId],
    queryFn: () => api<{ data: Incident }>(`/api/v1/incidents/${incidentId}`),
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
  const incident = detail.data?.data;
  const recommendMode = incident?.currentUnitId ? "backup" : "primary";
  const recommendations = useQuery({
    queryKey: ["recommendations", incidentId, recommendMode],
    queryFn: () => api<{ data: Array<{ id: string; callSign: string; score: number | null; reason: string; simulated: boolean }>; meta: { estimator: string; roadRouting: string } }>(`/api/v1/incidents/${incidentId}/recommendations?mode=${recommendMode}`),
    enabled: can(user, "incidents:assign") && Boolean(incident) && !["resolved", "cancelled"].includes(incident?.status ?? ""),
  });
  const [unitId, setUnitId] = useState("");
  const [stationId, setStationId] = useState("");
  const [note, setNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["incident", incidentId] });
    await queryClient.invalidateQueries({ queryKey: ["incidents"] });
    await queryClient.invalidateQueries({ queryKey: ["units"] });
    await queryClient.invalidateQueries({ queryKey: ["dispatch-summary"] });
  };

  const changeStatus = useMutation({
    mutationFn: (status: IncidentStatus) =>
      api(`/api/v1/incidents/${incidentId}/status`, { method: "POST", body: JSON.stringify({ status }) }),
    onSuccess: refresh,
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Status update failed."),
  });
  const assign = useMutation({
    mutationFn: (path: "assign" | "reassign" | "backup") => api(`/api/v1/incidents/${incidentId}/${path}`, { method: "POST", body: JSON.stringify({ unitId }) }),
    onSuccess: async () => {
      setUnitId("");
      await refresh();
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Assignment failed."),
  });
  const moveStation = useMutation({
    mutationFn: () => api(`/api/v1/incidents/${incidentId}/station`, { method: "POST", body: JSON.stringify({ stationId }) }),
    onSuccess: async () => {
      setStationId("");
      await refresh();
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Station assignment failed."),
  });
  const acknowledge = useMutation({
    mutationFn: (assignmentId: string) => api(`/api/v1/incidents/${incidentId}/assignments/${assignmentId}/acknowledge`, { method: "POST" }),
    onSuccess: refresh,
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Acknowledgement failed."),
  });
  const addNote = useMutation({
    mutationFn: () => api(`/api/v1/incidents/${incidentId}/notes`, { method: "POST", body: JSON.stringify({ body: note }) }),
    onSuccess: async () => {
      setNote("");
      await refresh();
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "The note was not saved."),
  });

  const nearby = useMemo(() => {
    if (!incident) return [];
    return (stations.data?.data ?? [])
      .map((station) => ({
        station,
        meters: distanceMeters(
          { latitude: incident.lastLatitude ?? incident.latitude, longitude: incident.lastLongitude ?? incident.longitude },
          station,
        ),
      }))
      .sort((left, right) => left.meters - right.meters)
      .slice(0, 4);
  }, [incident, stations.data]);

  if (detail.isLoading) return <LoadingLine>Loading incident…</LoadingLine>;
  if (detail.isError || !incident) {
    return <p className="px-3 py-4 text-sm text-danger">{detail.error instanceof ApiError ? detail.error.message : "Incident could not be loaded."}</p>;
  }

  const owns = incident.assignments.some(
    (assignment) => assignment.officer?.id === user?.id || (user?.unitId != null && assignment.unit.id === user.unitId),
  );
  const transitions = INCIDENT_TRANSITIONS[incident.status];
  const staff = can(user, "incidents:update_status") && user?.role !== "officer";
  const allowed = (status: IncidentStatus) => {
    if (!transitions.includes(status)) return false;
    if (user?.role === "officer") return OFFICER_STATUS_TARGETS.includes(status) && owns;
    return staff;
  };
  const canAssign = can(user, "incidents:assign") && ["reported", "acknowledged", "escalated"].includes(incident.status);
  const canMoveStation = can(user, "incidents:assign") && !["resolved", "cancelled"].includes(incident.status);
  const available = (units.data?.data ?? []).filter((unit) => unit.status === "available");
  const liveLat = incident.lastLatitude ?? incident.latitude;
  const liveLng = incident.lastLongitude ?? incident.longitude;
  const points = [
    {
      id: `${incident.id}-initial`,
      lat: incident.latitude,
      lng: incident.longitude,
      color: "#5C6B7E",
      label: "Initial GPS",
      radius: 6,
      accuracyMeters: incident.accuracyMeters,
    },
    {
      id: incident.id,
      lat: liveLat,
      lng: liveLng,
      color: CATEGORY_COLOR[incident.category],
      label: `${incident.reference} · ${INCIDENT_STATUS_LABELS[incident.status]}`,
      radius: 8,
      accuracyMeters: incident.lastAccuracyMeters ?? incident.accuracyMeters,
    },
  ];

  return (
    <div className="text-sm">
      <div className="border-b border-line px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-ink">{incident.reference}</p>
            <p className="text-muted">{INCIDENT_CATEGORY_LABELS[incident.category]}{incident.isSimulated ? " · Simulated" : ""}</p>
          </div>
          <StatusMark status={incident.status} />
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-xs">
          <SeverityMark severity={incident.severity} />
          <span className="text-muted">Received {formatWhen(incident.createdAt)}</span>
        </div>
      </div>
      <OpsMap height={220} center={[liveLat, liveLng]} points={points} />
      <dl className="grid grid-cols-[108px_1fr] gap-y-1.5 px-3 py-3">
        <dt className="text-muted">Description</dt>
        <dd>{incident.description || "None recorded"}</dd>
        <dt className="text-muted">Reporter</dt>
        <dd>{incident.anonymous ? "Anonymous" : incident.reporterPhone}</dd>
        <dt className="text-muted">Initial GPS</dt>
        <dd>
          {incident.latitude.toFixed(5)}, {incident.longitude.toFixed(5)}
          {incident.accuracyMeters != null ? ` · ${Math.round(incident.accuracyMeters)} m` : ""}
          <span className="block text-xs text-muted">{formatWhen(incident.locationRecordedAt ?? incident.createdAt)}</span>
        </dd>
        <dt className="text-muted">Live location</dt>
        <dd>
          {liveLat.toFixed(5)}, {liveLng.toFixed(5)}
          {incident.lastAccuracyMeters != null ? ` · ${Math.round(incident.lastAccuracyMeters)} m` : ""}
          <span className="block text-xs text-muted">Last update {formatWhen(incident.lastLocationAt)}</span>
        </dd>
        <dt className="text-muted">Place</dt>
        <dd>{incident.addressText || "No landmark"}</dd>
        <dt className="text-muted">Station</dt>
        <dd>{incident.station ? `${incident.station.name} (${incident.station.code})` : "Unassigned"}{incident.station?.phone ? ` · ${incident.station.phone}` : ""}</dd>
        <dt className="text-muted">Unit</dt>
        <dd>{incident.assignments[0] ? `${incident.assignments[0].unit.callSign} · ${incident.assignments[0].status}` : "None"}</dd>
        <dt className="text-muted">Officers</dt>
        <dd>{incident.assignments.map((item) => item.officer?.fullName).filter(Boolean).join(", ") || "None assigned"}</dd>
        <dt className="text-muted">Acknowledged</dt>
        <dd>{incident.acknowledgedAt ? formatWhen(incident.acknowledgedAt) : "Waiting"}</dd>
      </dl>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Nearby stations</h2>
        <ul className="mt-2 space-y-1">
          {nearby.length === 0 ? <li className="text-muted">Station list is not available.</li> : null}
          {nearby.map(({ station, meters }) => (
            <li key={station.id} className="flex items-center justify-between gap-2">
              <span>{station.code} · {(meters / 1000).toFixed(1)} km{station.phone ? ` · ${station.phone}` : ""}</span>
              {canMoveStation ? (
                <button type="button" className="text-blue" onClick={() => setStationId(station.id)}>Use</button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Dispatch</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {(["acknowledged", "escalated", "en_route", "on_scene", "resolved"] as IncidentStatus[]).filter(allowed).map((status) => (
            <Button key={status} type="button" variant={status === "escalated" ? "danger" : "primary"} disabled={changeStatus.isPending} onClick={() => changeStatus.mutate(status)}>
              {ACTION_LABELS[status]}
            </Button>
          ))}
          {allowed("cancelled") ? (
            <Button
              type="button"
              onClick={() => {
                if (!confirmCancel) {
                  setConfirmCancel(true);
                  return;
                }
                changeStatus.mutate("cancelled");
                setConfirmCancel(false);
              }}
            >
              {confirmCancel ? "Confirm cancel" : "Cancel incident"}
            </Button>
          ) : null}
        </div>
        {canMoveStation ? (
          <div className="mt-2 flex gap-2">
            <Select className="h-8" value={stationId} onChange={(event) => setStationId(event.target.value)}>
              <option value="">Assign station</option>
              {(stations.data?.data ?? []).map((station) => (
                <option key={station.id} value={station.id}>{station.code} · {station.name}</option>
              ))}
            </Select>
            <Button type="button" variant="primary" disabled={!stationId || moveStation.isPending} onClick={() => moveStation.mutate()}>
              Set station
            </Button>
          </div>
        ) : null}
        {can(user, "incidents:assign") && !["resolved", "cancelled"].includes(incident.status) ? (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted">
              Ranked by GPS distance, station jurisdiction, and availability.
              {recommendations.data?.meta.roadRouting === "not_configured" ? " Road routing is selected but no road service is configured, so GPS distance is used." : ""}
            </p>
            <ul className="text-xs">
              {(recommendations.data?.data ?? []).map((row) => (
                <li key={row.id}>
                  <button type="button" className="text-blue" onClick={() => setUnitId(row.id)}>{row.callSign}</button>
                  {row.simulated ? " · Demo unit" : ""} · {row.score != null ? `${Math.round(row.score)} m` : "—"} · {row.reason}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Select className="h-8" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                <option value="">Select unit</option>
                {available.map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.callSign}{unit.isSimulated ? " · Demo unit" : ""}</option>
                ))}
              </Select>
              {canAssign ? <Button type="button" variant="primary" disabled={!unitId || assign.isPending} onClick={() => assign.mutate("assign")}>Dispatch</Button> : null}
              {incident.currentUnitId ? <Button type="button" disabled={!unitId || assign.isPending} onClick={() => assign.mutate("reassign")}>Reassign</Button> : null}
              {incident.currentUnitId ? <Button type="button" disabled={!unitId || assign.isPending} onClick={() => assign.mutate("backup")}>Request backup</Button> : null}
            </div>
          </div>
        ) : null}
        {(can(user, "incidents:update_status") || can(user, "incidents:assign")) ? incident.assignments.filter((item) => item.status === "assigned").map((item) => (
          <Button key={item.id} type="button" onClick={() => acknowledge.mutate(item.id)}>Acknowledge {item.unit.callSign}</Button>
        )) : null}
        {canAssign && available.length === 0 ? <p className="mt-2 text-xs text-muted">No available units.</p> : null}
        {error ? <p className="mt-2 text-danger">{error}</p> : null}
      </section>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Location history</h2>
        <ul className="mt-2 space-y-1 text-xs">
          <li>Initial · {incident.latitude.toFixed(5)}, {incident.longitude.toFixed(5)} · {formatWhen(incident.locationRecordedAt ?? incident.createdAt)}</li>
          {(incident.locations ?? []).map((point) => (
            <li key={point.id}>
              {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
              {point.accuracyMeters != null ? ` · ${Math.round(point.accuracyMeters)} m` : ""} · {formatWhen(point.recordedAt)}
            </li>
          ))}
          {(incident.locations ?? []).length === 0 ? <li className="text-muted">No later GPS updates.</li> : null}
        </ul>
      </section>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Timeline</h2>
        <ol className="mt-2 space-y-2">
          {(incident.statusHistory ?? []).length === 0 ? <li className="text-muted">No status changes yet.</li> : null}
          {(incident.statusHistory ?? []).map((entry) => (
            <li key={entry.id}>
              <p>{entry.fromStatus ? INCIDENT_STATUS_LABELS[entry.fromStatus as IncidentStatus] : "Opened"} → {INCIDENT_STATUS_LABELS[entry.toStatus as IncidentStatus]}</p>
              <p className="text-xs text-muted">{formatWhen(entry.createdAt)}{entry.note ? ` · ${entry.note}` : ""}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Internal notes</h2>
        <ul className="mt-2 space-y-2">
          {(incident.notes ?? []).length === 0 ? <li className="text-muted">No notes.</li> : null}
          {(incident.notes ?? []).map((item) => (
            <li key={item.id}>
              <p>{item.body}</p>
              <p className="text-xs text-muted">{item.author.fullName} · {formatWhen(item.createdAt)}</p>
            </li>
          ))}
        </ul>
        {can(user, "incidents:update_status") ? (
          <form
            className="mt-2 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (note.trim()) addNote.mutate();
            }}
          >
            <Field label="Add a note">
              <TextArea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <Button type="submit" disabled={!note.trim() || addNote.isPending}>Save note</Button>
          </form>
        ) : null}
      </section>

      <section className="border-t border-line px-3 py-3">
        <h2 className="text-sm font-semibold text-ink">Evidence</h2>
        <p className="mt-2 text-muted">No evidence files are stored for this incident.</p>
      </section>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_SEVERITIES,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUSES,
  INCIDENT_STATUS_LABELS,
} from "@resqlink/shared";
import { ApiError, api, apiText } from "../../lib/api";
import { can, useAuthStore } from "../../lib/auth-store";
import { useDeskStore } from "../../lib/desk";
import { CATEGORY_COLOR, formatWhen } from "../../lib/format";
import type { Incident, StationRecord, UnitRecord } from "../../lib/types";
import { OPS_LEGEND, OpsMap } from "../../components/map/OpsMap";
import { Button, EmptyLine, ErrorLine, LoadingLine, Pagination, Select, SeverityMark, StatusMark, TextInput } from "../../components/ui";
import { mapCenter } from "../../lib/map-center";
import { IncidentDetail } from "./IncidentDetail";

const PAGE_SIZE = 25;

export function IncidentBoard({ layout }: { layout: "table" | "map" }) {
  const user = useAuthStore((state) => state.user);
  const freshIds = useDeskStore((state) => state.freshIds);
  const sound = useDeskStore((state) => state.sound);
  const setSound = useDeskStore((state) => state.setSound);
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState("createdAt");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("incident"));
  const pageSize = layout === "map" ? 100 : PAGE_SIZE;
  const query = new URLSearchParams({
    limit: String(pageSize),
    offset: String(layout === "map" ? 0 : (page - 1) * pageSize),
    sort,
    order,
  });
  if (status) query.set("status", status);
  if (severity) query.set("severity", severity);
  if (category) query.set("category", category);
  if (deferredSearch.trim()) query.set("q", deferredSearch.trim());
  const incidents = useQuery({
    queryKey: ["incidents", query.toString()],
    queryFn: () => api<{ data: Incident[]; meta: { total: number } }>(`/api/v1/incidents?${query.toString()}`),
    refetchInterval: 15_000,
  });
  const units = useQuery({
    queryKey: ["units"],
    queryFn: () => api<{ data: UnitRecord[] }>("/api/v1/units"),
    enabled: can(user, "units:read") && layout === "map",
  });
  const stations = useQuery({
    queryKey: ["stations"],
    queryFn: () => api<{ data: StationRecord[] }>("/api/v1/stations?limit=100"),
    enabled: can(user, "stations:read") && layout === "map",
  });
  const rows = incidents.data?.data ?? [];
  const total = incidents.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const points = useMemo(() => {
    const incidentPoints = rows.map((row) => ({
      id: row.id,
      lat: row.lastLatitude ?? row.latitude,
      lng: row.lastLongitude ?? row.longitude,
      color: row.severity === "critical" ? "#C40000" : CATEGORY_COLOR[row.category],
      label: `${row.reference} · ${row.severity} · ${INCIDENT_STATUS_LABELS[row.status]}${row.lastLocationAt ? ` · updated ${formatWhen(row.lastLocationAt)}` : ""}`,
      radius: 8,
      accuracyMeters: row.lastAccuracyMeters ?? row.accuracyMeters,
    }));
    if (layout !== "map") return incidentPoints;
    const stationPoints = (stations.data?.data ?? []).map((station) => ({
      id: `station-${station.id}`,
      lat: station.latitude,
      lng: station.longitude,
      color: "#0D1857",
      label: station.isSimulated ? `Demo station · ${station.code}` : `${station.code} · station`,
      radius: 5,
    }));
    const unitPoints = (units.data?.data ?? [])
      .filter((unit) => unit.latitude != null && unit.longitude != null && unit.status !== "offline" && unit.status !== "unavailable")
      .map((unit) => ({
        id: `unit-${unit.id}`,
        lat: unit.latitude as number,
        lng: unit.longitude as number,
        color: "#1E3178",
        label: `${unit.isSimulated ? "Demo unit · " : ""}${unit.callSign} · ${unit.status}`,
        radius: 6,
      }));
    return [...incidentPoints, ...stationPoints, ...unitPoints];
  }, [rows, layout, stations.data, units.data]);

  function choose(id: string) {
    setSelectedId(id);
    const next = new URLSearchParams(params);
    next.set("incident", id);
    setParams(next, { replace: true });
  }

  function toggleSort(field: string) {
    setPage(1);
    if (sort === field) {
      setOrder((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSort(field);
    setOrder("desc");
  }

  async function exportCsv() {
    const csv = await apiText("/api/v1/incidents/export");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "incidents.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const header = (field: string, label: string) => (
    <th className="px-2 py-2 font-medium">
      <button type="button" className="text-left" onClick={() => toggleSort(field)}>
        {label}{sort === field ? (order === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <div className="flex h-full min-h-[560px] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-3 py-2">
        <Select className="h-8 w-36" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {INCIDENT_STATUSES.map((item) => <option key={item} value={item}>{INCIDENT_STATUS_LABELS[item]}</option>)}
        </Select>
        <Select className="h-8 w-32" value={severity} onChange={(event) => { setSeverity(event.target.value); setPage(1); }}>
          <option value="">All severities</option>
          {INCIDENT_SEVERITIES.map((item) => <option key={item} value={item}>{INCIDENT_SEVERITY_LABELS[item]}</option>)}
        </Select>
        <Select className="h-8 w-44" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {INCIDENT_CATEGORIES.map((item) => <option key={item} value={item}>{INCIDENT_CATEGORY_LABELS[item]}</option>)}
        </Select>
        <TextInput className="h-8 w-44" aria-label="Search reference" placeholder="Search reference" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={sound} onChange={(event) => setSound(event.target.checked)} />
          Sound for new emergencies
        </label>
        <span className="text-xs text-muted">{total} records</span>
        {can(user, "incidents:export") ? (
          <Button type="button" className="ml-auto h-8" onClick={() => void exportCsv()}>Export CSV</Button>
        ) : null}
      </div>
      {incidents.isLoading ? <LoadingLine>Loading the queue…</LoadingLine> : null}
      {incidents.isError ? (
        <ErrorLine error={incidents.error} onRetry={() => void incidents.refetch()}>
          {incidents.error instanceof ApiError ? incidents.error.message : "Incidents could not be loaded."}
        </ErrorLine>
      ) : null}
      {!incidents.isLoading && rows.length === 0 ? <EmptyLine>No incidents match these filters.</EmptyLine> : null}
      {rows.length > 0 ? (
        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-h-0 overflow-auto bg-white">
            {layout === "map" ? (
              <OpsMap
                height="100%"
                center={mapCenter([
                  selected ? { lat: selected.lastLatitude ?? selected.latitude, lng: selected.lastLongitude ?? selected.longitude } : null,
                  rows[0] ? { lat: rows[0].lastLatitude ?? rows[0].latitude, lng: rows[0].lastLongitude ?? rows[0].longitude } : null,
                ]) ?? [rows[0]?.latitude ?? 0, rows[0]?.longitude ?? 0]}
                points={points}
                legend={OPS_LEGEND}
                onSelect={(id) => {
                  if (!id.startsWith("unit-") && !id.startsWith("station-")) choose(id);
                }}
              />
            ) : (
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-canvas text-xs text-muted">
                  <tr>
                    {header("createdAt", "Received")}
                    {header("reference", "Incident")}
                    {header("category", "Category")}
                    {header("severity", "Severity")}
                    <th className="px-2 py-2 font-medium">Location</th>
                    <th className="px-2 py-2 font-medium">Station</th>
                    <th className="px-2 py-2 font-medium">Unit</th>
                    {header("status", "Status")}
                    <th className="px-2 py-2 font-medium">Acknowledged</th>
                    <th className="px-2 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const fresh = freshIds.includes(row.id) || (row.status === "reported" && Date.now() - new Date(row.createdAt).getTime() < 120_000);
                    return (
                      <tr key={row.id} className={`cursor-pointer border-t border-line ${selectedId === row.id ? "bg-selected" : fresh ? "border-l-2 border-l-danger bg-danger-soft" : "hover:bg-canvas"}`} onClick={() => choose(row.id)}>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatWhen(row.createdAt)}</td>
                        <td className="px-2 py-1.5 font-medium text-blue">{row.reference}</td>
                        <td className="px-2 py-1.5">{INCIDENT_CATEGORY_LABELS[row.category]}</td>
                        <td className="px-2 py-1.5"><SeverityMark severity={row.severity} /></td>
                        <td className="px-2 py-1.5">
                          {(row.lastLatitude ?? row.latitude).toFixed(4)}, {(row.lastLongitude ?? row.longitude).toFixed(4)}
                          <span className="block text-xs text-muted">{row.addressText || (row.lastAccuracyMeters != null ? `${Math.round(row.lastAccuracyMeters)} m` : "")}</span>
                        </td>
                        <td className="px-2 py-1.5">{row.station?.code ?? "—"}</td>
                        <td className="px-2 py-1.5">{row.assignments[0]?.unit.callSign ?? "—"}</td>
                        <td className="px-2 py-1.5"><StatusMark status={row.status} /></td>
                        <td className="px-2 py-1.5">{row.acknowledgedAt ? formatWhen(row.acknowledgedAt) : "Waiting"}</td>
                        <td className="px-2 py-1.5">
                          <button type="button" className="text-blue" onClick={() => choose(row.id)}>Open</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {layout === "table" ? <Pagination page={page} pages={pages} onPage={setPage} /> : null}
          </div>
          <aside className="min-h-0 overflow-auto border-l border-line bg-white">
            {selectedId ? <IncidentDetail incidentId={selectedId} /> : <p className="px-3 py-4 text-sm text-muted">Select an incident to review location, assignment, and history.</p>}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

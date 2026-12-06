import type { ReactNode } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import {
  ROLE_LABELS,
  permissionsFor,
  type RoleKey,
  UNIT_STATUSES,
  UNIT_STATUS_LABELS,
  UNIT_TYPE_LABELS,
  UNIT_TYPES,
  createStationSchema,
  createUnitSchema,
  createUserSchema,
  emergencyContactSchema,
} from "@resqlink/shared";
import { ApiError, api } from "../../lib/api";
import { can, useAuthStore } from "../../lib/auth-store";
import { formatWhen } from "../../lib/format";
import type { CommandRecord, StationRecord, UnitRecord } from "../../lib/types";
import { OpsMap } from "../../components/map/OpsMap";
import { BrandMark } from "../../components/BrandMark";
import { BRAND } from "../../branding";
import { Button, EmptyLine, ErrorLine, Field, LoadingLine, Notice, Select, TextInput } from "../../components/ui";
import type { PublicConfig } from "../../lib/types";

const userFormSchema = createUserSchema.extend({
  stationId: z.union([z.string().uuid(), z.literal("")]).optional(),
  unitId: z.union([z.string().uuid(), z.literal("")]).optional(),
  tenantId: z.union([z.string().uuid(), z.literal("")]).optional(),
  commandId: z.union([z.string().uuid(), z.literal("")]).optional(),
  phone: z.union([z.string().trim().min(7).max(20), z.literal("")]).optional(),
});

function Panel({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto border border-line bg-white">{children}</div>;
}

export function UnitsPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const units = useQuery({ queryKey: ["units"], queryFn: () => api<{ data: UnitRecord[] }>("/api/v1/units") });
  const stations = useQuery({
    queryKey: ["stations"],
    queryFn: () => api<{ data: StationRecord[] }>("/api/v1/stations"),
    enabled: can(user, "units:manage"),
  });
  const form = useForm<z.infer<typeof createUnitSchema>>({ resolver: zodResolver(createUnitSchema) });
  const create = useMutation({
    mutationFn: (values: z.infer<typeof createUnitSchema>) => api("/api/v1/units", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: () => {
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ["units"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Could not create the unit."),
  });
  const locate = useMutation({
    mutationFn: (id: string) =>
      new Promise<void>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            api(`/api/v1/units/${id}/location`, {
              method: "POST",
              body: JSON.stringify({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy }),
            })
              .then(() => resolve())
              .catch(reject);
          },
          () => reject(new Error("Location permission was denied.")),
        );
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
    onError: (reason) => setError(reason instanceof Error ? reason.message : "Location update failed."),
  });

  return (
    <section className="space-y-3 p-4">
      {units.isLoading ? <LoadingLine>Loading units…</LoadingLine> : null}
      {units.isError ? <ErrorLine error={units.error}>Units could not be loaded.</ErrorLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Call sign</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Station</th>
              <th className="px-3 py-2 font-medium">Personnel</th>
              <th className="px-3 py-2 font-medium">Shift</th>
              <th className="px-3 py-2 font-medium">Incident</th>
              <th className="px-3 py-2 font-medium">Location</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {(units.data?.data ?? []).map((unit) => (
              <tr key={unit.id} className="border-t border-line">
                <td className="px-3 py-2 font-medium">{unit.callSign}{unit.isSimulated ? " · Demo unit" : ""}</td>
                <td className="px-3 py-2">{UNIT_TYPE_LABELS[unit.type as keyof typeof UNIT_TYPE_LABELS] ?? unit.type}</td>
                <td className={`px-3 py-2 ${unit.status === "available" ? "text-ok" : unit.status === "offline" || unit.status === "unavailable" ? "text-muted" : "text-warn"}`}>{UNIT_STATUS_LABELS[unit.status as keyof typeof UNIT_STATUS_LABELS] ?? unit.status}</td>
                <td className="px-3 py-2">{unit.station.code}</td>
                <td className="px-3 py-2">{unit.officers?.map((officer) => officer.fullName).join(", ") || "—"}</td>
                <td className="px-3 py-2">{unit.shiftLabel || "—"}</td>
                <td className="px-3 py-2">{unit.currentIncidents?.[0]?.reference ?? "—"}</td>
                <td className="px-3 py-2">{unit.latitude != null ? `${unit.latitude.toFixed(4)}, ${unit.longitude?.toFixed(4)}` : "No shared fix"}{unit.lastLocationAt ? ` · ${formatWhen(unit.lastLocationAt)}` : ""}</td>
                <td className="px-3 py-2">
                  {user?.unitId === unit.id ? (
                    <Button type="button" disabled={locate.isPending} onClick={() => locate.mutate(unit.id)}>
                      Send my location
                    </Button>
                  ) : can(user, "units:manage") ? (
                    <UnitStatusControl unitId={unit.id} status={unit.status} />
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(units.data?.data.length ?? 0) === 0 && !units.isLoading ? <EmptyLine>No response units.</EmptyLine> : null}
      </Panel>
      {can(user, "units:manage") ? (
        <form className="grid gap-3 border border-line bg-white p-3 md:grid-cols-4" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          <Field label="Station" error={form.formState.errors.stationId?.message}>
            <Select {...form.register("stationId")}>
              <option value="">Select</option>
              {stations.data?.data.map((station) => (
                <option key={station.id} value={station.id}>{station.code}</option>
              ))}
            </Select>
          </Field>
          <Field label="Call sign" error={form.formState.errors.callSign?.message}>
            <TextInput {...form.register("callSign")} />
          </Field>
          <Field label="Type" error={form.formState.errors.type?.message}>
            <Select {...form.register("type")}>
              {UNIT_TYPES.map((type) => (
                <option key={type} value={type}>{UNIT_TYPE_LABELS[type]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Shift" error={form.formState.errors.shiftLabel?.message}>
            <TextInput {...form.register("shiftLabel")} placeholder="Day" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" variant="primary" disabled={create.isPending}>Add demo unit</Button>
          </div>
          {error ? <p className="text-sm text-danger md:col-span-4">{error}</p> : null}
        </form>
      ) : null}
    </section>
  );
}

function UnitStatusControl({ unitId, status }: { unitId: string; status: string }) {
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (next: string) => api(`/api/v1/units/${unitId}/status`, { method: "PATCH", body: JSON.stringify({ status: next }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });
  return (
    <Select value={status} onChange={(event) => update.mutate(event.target.value)} className="h-8">
      {UNIT_STATUSES.map((item) => (
        <option key={item} value={item}>{UNIT_STATUS_LABELS[item]}</option>
      ))}
    </Select>
  );
}

export function StationsPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const stations = useQuery({ queryKey: ["stations"], queryFn: () => api<{ data: StationRecord[] }>("/api/v1/stations") });
  const commands = useQuery({
    queryKey: ["commands"],
    queryFn: () => api<{ data: CommandRecord[] }>("/api/v1/commands"),
    enabled: can(user, "stations:manage"),
  });
  const form = useForm<z.infer<typeof createStationSchema>>({
    resolver: zodResolver(createStationSchema),
    defaultValues: { jurisdictionRadiusMeters: 5000, routingStrategy: "gps_availability" },
  });
  const create = useMutation({
    mutationFn: (values: z.infer<typeof createStationSchema>) =>
      api("/api/v1/stations", {
        method: "POST",
        body: JSON.stringify({ ...values, latitude: Number(values.latitude), longitude: Number(values.longitude) }),
      }),
    onSuccess: () => {
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ["stations"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Could not create the station."),
  });

  return (
    <section className="space-y-3 p-4">
      {stations.isLoading ? <LoadingLine>Loading stations…</LoadingLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Code</th>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Phone</th>
              <th className="px-3 py-2 font-medium">Jurisdiction</th>
              <th className="px-3 py-2 font-medium">Routing</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {stations.data?.data.map((station) => (
              <tr key={station.id} className="border-t border-line">
                <td className="px-3 py-2 font-medium">
                  <button type="button" className="text-blue" onClick={() => setSelectedId(station.id)}>{station.code}</button>
                </td>
                <td className="px-3 py-2">{station.name}{station.isSimulated ? " · Demo station" : ""}</td>
                <td className="px-3 py-2">{station.phone ?? "—"}</td>
                <td className="px-3 py-2">{(station.jurisdictionRadiusMeters / 1000).toFixed(1)} km</td>
                <td className="px-3 py-2">{station.routingStrategy === "road_when_configured" ? "Road when configured" : "GPS and availability"}</td>
                <td className="px-3 py-2">{station.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(stations.data?.data.length ?? 0) === 0 && !stations.isLoading ? <EmptyLine>No stations.</EmptyLine> : null}
      </Panel>
      {selectedId ? <StationDetail stationId={selectedId} /> : null}
      {can(user, "stations:manage") ? (
        <form className="grid gap-3 border border-line bg-white p-3 md:grid-cols-3" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          <Field label="Command" error={form.formState.errors.commandId?.message}>
            <Select {...form.register("commandId")}>
              <option value="">Select</option>
              {commands.data?.data.map((command) => (
                <option key={command.id} value={command.id}>{command.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Name" error={form.formState.errors.name?.message}><TextInput {...form.register("name")} /></Field>
          <Field label="Code" error={form.formState.errors.code?.message}><TextInput {...form.register("code")} /></Field>
          <Field label="Address" error={form.formState.errors.address?.message}><TextInput {...form.register("address")} /></Field>
          <Field label="Phone" error={form.formState.errors.phone?.message}><TextInput {...form.register("phone")} /></Field>
          <Field label="Jurisdiction meters" error={form.formState.errors.jurisdictionRadiusMeters?.message}>
            <TextInput type="number" {...form.register("jurisdictionRadiusMeters", { valueAsNumber: true })} />
          </Field>
          <Field label="Dispatch routing" error={form.formState.errors.routingStrategy?.message}>
            <Select {...form.register("routingStrategy")}>
              <option value="gps_availability">GPS and availability</option>
              <option value="road_when_configured">Road distance when a routing service is configured</option>
            </Select>
          </Field>
          <Field label="Latitude" error={form.formState.errors.latitude?.message}>
            <TextInput {...form.register("latitude", { valueAsNumber: true })} />
          </Field>
          <Field label="Longitude" error={form.formState.errors.longitude?.message}>
            <TextInput {...form.register("longitude", { valueAsNumber: true })} />
          </Field>
          <div className="md:col-span-3">
            <Button type="submit" variant="primary" disabled={create.isPending}>Register demo station</Button>
            {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          </div>
        </form>
      ) : null}
    </section>
  );
}

type StationDetailRecord = StationRecord & {
  units: Array<{ id: string; callSign: string; type: string; status: string; shiftLabel: string | null; isSimulated: boolean }>;
  personnel: Array<{ id: string; fullName: string; email: string; roleKey: RoleKey; status: string }>;
  incidents: Array<{ id: string; reference: string; status: string; category: string; createdAt: string }>;
};

function StationDetail({ stationId }: { stationId: string }) {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ["station", stationId],
    queryFn: () => api<{ data: StationDetailRecord }>(`/api/v1/stations/${stationId}`),
  });
  const station = detail.data?.data;
  const form = useForm({
    values: station
      ? {
          name: station.name,
          address: station.address,
          phone: station.phone ?? "",
          latitude: station.latitude,
          longitude: station.longitude,
          jurisdictionRadiusMeters: station.jurisdictionRadiusMeters,
          routingStrategy: station.routingStrategy,
        }
      : undefined,
  });
  const save = useMutation({
    mutationFn: (values: { name: string; address: string; phone: string; latitude: number; longitude: number; jurisdictionRadiusMeters: number; routingStrategy: string }) =>
      api(`/api/v1/stations/${stationId}`, { method: "PATCH", body: JSON.stringify(values) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["station", stationId] });
      void queryClient.invalidateQueries({ queryKey: ["stations"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Station was not saved."),
  });
  const setStatus = useMutation({
    mutationFn: (status: "active" | "inactive") => api(`/api/v1/stations/${stationId}/${status === "active" ? "activate" : "deactivate"}`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["station", stationId] });
      void queryClient.invalidateQueries({ queryKey: ["stations"] });
    },
  });
  if (detail.isLoading) return <LoadingLine>Loading station…</LoadingLine>;
  if (!station) return <ErrorLine error={detail.error}>Station could not be loaded.</ErrorLine>;
  return (
    <div className="grid gap-3 border border-line bg-white p-3 lg:grid-cols-[1fr_280px]">
      <div className="space-y-3">
        <p className="text-sm font-medium">{station.name}{station.isSimulated ? " · Demo station" : ""}</p>
        {can(user, "stations:manage") ? (
          <form className="grid gap-3 md:grid-cols-3" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
            <Field label="Name"><TextInput {...form.register("name")} /></Field>
            <Field label="Address"><TextInput {...form.register("address")} /></Field>
            <Field label="Phone"><TextInput {...form.register("phone")} /></Field>
            <Field label="Latitude"><TextInput type="number" step="any" {...form.register("latitude", { valueAsNumber: true })} /></Field>
            <Field label="Longitude"><TextInput type="number" step="any" {...form.register("longitude", { valueAsNumber: true })} /></Field>
            <Field label="Jurisdiction meters"><TextInput type="number" {...form.register("jurisdictionRadiusMeters", { valueAsNumber: true })} /></Field>
            <Field label="Dispatch routing">
              <Select {...form.register("routingStrategy")}>
                <option value="gps_availability">GPS and availability</option>
                <option value="road_when_configured">Road distance when a routing service is configured</option>
              </Select>
            </Field>
            <div className="flex items-end gap-2 md:col-span-2">
              <Button type="submit" variant="primary" disabled={save.isPending}>Save station</Button>
              <Button type="button" onClick={() => setStatus.mutate(station.status === "active" ? "inactive" : "active")}>
                {station.status === "active" ? "Deactivate" : "Activate"}
              </Button>
            </div>
            {error ? <p className="text-sm text-danger md:col-span-3">{error}</p> : null}
          </form>
        ) : null}
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted">Units</h3>
            <ul className="mt-1 text-sm">{station.units.map((unit) => <li key={unit.id}>{unit.callSign} · {UNIT_STATUS_LABELS[unit.status as keyof typeof UNIT_STATUS_LABELS] ?? unit.status}{unit.isSimulated ? " · Demo unit" : ""}</li>)}</ul>
            {station.units.length === 0 ? <p className="text-sm text-muted">No units.</p> : null}
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted">Personnel</h3>
            <ul className="mt-1 text-sm">{station.personnel.map((person) => <li key={person.id}>{person.fullName} · {ROLE_LABELS[person.roleKey]}</li>)}</ul>
            {station.personnel.length === 0 ? <p className="text-sm text-muted">No personnel.</p> : null}
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted">Incidents</h3>
            <ul className="mt-1 text-sm">{station.incidents.map((incident) => <li key={incident.id}><Link className="text-blue" to={`/app/incidents/${incident.id}`}>{incident.reference}</Link> · {incident.status}</li>)}</ul>
            {station.incidents.length === 0 ? <p className="text-sm text-muted">No incidents.</p> : null}
          </div>
        </div>
      </div>
      <OpsMap height={240} center={[station.latitude, station.longitude]} points={[{ id: station.id, lat: station.latitude, lng: station.longitude, color: "#0D1857", label: station.isSimulated ? `Demo station · ${station.code}` : station.code, radius: 6 }]} />
    </div>
  );
}

type UserRow = {
  id: string;
  fullName: string;
  email: string;
  role: keyof typeof ROLE_LABELS;
  status: string;
  commandId: string | null;
  stationId: string | null;
  unitId: string | null;
  station: { code: string } | null;
  unit: { callSign: string } | null;
};

export function UsersPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<{ data: UserRow[] }>("/api/v1/users") });
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => api<{ data: Array<{ id: string; name: string }> }>("/api/v1/tenants"),
    enabled: user?.role === "platform_admin",
  });
  const stations = useQuery({ queryKey: ["stations"], queryFn: () => api<{ data: StationRecord[] }>("/api/v1/stations") });
  const units = useQuery({ queryKey: ["units"], queryFn: () => api<{ data: UnitRecord[] }>("/api/v1/units") });
  const commands = useQuery({
    queryKey: ["commands"],
    queryFn: () => api<{ data: CommandRecord[] }>("/api/v1/commands"),
    enabled: can(user, "commands:read"),
  });
  const form = useForm<z.infer<typeof userFormSchema>>({ resolver: zodResolver(userFormSchema), defaultValues: { role: "officer" } });
  const selectedRole = form.watch("role");
  const create = useMutation({
    mutationFn: (values: z.infer<typeof userFormSchema>) =>
      api("/api/v1/users", { method: "POST", body: JSON.stringify({ ...values, stationId: values.stationId || undefined, unitId: values.unitId || undefined, phone: values.phone || undefined, tenantId: values.tenantId || undefined, commandId: values.commandId || undefined }) }),
    onSuccess: () => {
      form.reset({ role: "officer" });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Could not create the user."),
  });
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const selectedUser = users.data?.data.find((row) => row.id === selectedUserId) ?? null;
  const activity = useQuery({
    queryKey: ["user-activity", selectedUserId],
    queryFn: () => api<{ data: Array<{ id: string; action: string; createdAt: string }> }>(`/api/v1/users/${selectedUserId}/activity`),
    enabled: Boolean(selectedUserId) && can(user, "users:read"),
  });
  const setStatus = useMutation({
    mutationFn: (input: { id: string; status: "active" | "disabled" }) =>
      api(`/api/v1/users/${input.id}/${input.status === "active" ? "activate" : "deactivate"}`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users"] }),
  });
  const assign = useMutation({
    mutationFn: (input: { id: string; role: string; commandId: string | null; stationId: string | null; unitId: string | null }) =>
      api(`/api/v1/users/${input.id}/assignment`, { method: "PATCH", body: JSON.stringify({ role: input.role, commandId: input.commandId, stationId: input.stationId, unitId: input.unitId }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users"] }),
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Assignment was not saved."),
  });
  const resetPassword = useMutation({
    mutationFn: (id: string) => api<{ data: { delivery: string; resetToken?: string } }>(`/api/v1/users/${id}/reset-password`, { method: "POST" }),
    onSuccess: (result) => {
      setResetNotice(result.data.resetToken
        ? `Email is not configured. Development reset token: ${result.data.resetToken}`
        : "A reset was issued and existing sessions were revoked. Email delivery is not configured.");
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "The reset was not issued."),
  });

  return (
    <section className="space-y-3 p-4">
      {users.isLoading ? <LoadingLine>Loading users…</LoadingLine> : null}
      {users.isError ? <ErrorLine error={users.error}>Users could not be loaded.</ErrorLine> : null}
      {!users.isLoading && !users.isError && users.data?.data.length === 0 ? <EmptyLine>No users in this command.</EmptyLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Email</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Station</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {users.data?.data.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-3 py-2"><button type="button" className="text-blue" onClick={() => { setSelectedUserId(row.id); setResetNotice(null); }}>{row.fullName}</button></td>
                <td className="px-3 py-2">{row.email}</td>
                <td className="px-3 py-2">{ROLE_LABELS[row.role]}</td>
                <td className="px-3 py-2">{row.station?.code ?? row.unit?.callSign ?? "—"}</td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2">
                  {can(user, "users:manage") && row.id !== user?.id ? (
                    <Button type="button" onClick={() => setStatus.mutate({ id: row.id, status: row.status === "active" ? "disabled" : "active" })}>
                      {row.status === "active" ? "Disable" : "Enable"}
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {selectedUser ? (
        <OfficerPanel
          key={selectedUser.id}
          row={selectedUser}
          commands={commands.data?.data ?? []}
          stations={stations.data?.data ?? []}
          units={units.data?.data ?? []}
          activity={activity.data?.data ?? []}
          canManage={can(user, "users:manage") && selectedUser.id !== user?.id}
          notice={resetNotice}
          onAssign={(values) => assign.mutate({ id: selectedUser.id, ...values })}
          onReset={() => resetPassword.mutate(selectedUser.id)}
        />
      ) : null}
      {can(user, "users:manage") ? (
        <form className="grid gap-3 border border-line bg-white p-3 md:grid-cols-3" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          {user?.role === "platform_admin" ? (
          <Field label="Command" error={form.formState.errors.tenantId?.message}>
            <Select {...form.register("tenantId")}>
              <option value="">Select</option>
              {tenants.data?.data.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
              ))}
            </Select>
          </Field>
        ) : null}
          <Field label="Full name" error={form.formState.errors.fullName?.message}><TextInput {...form.register("fullName")} /></Field>
          <Field label="Email" error={form.formState.errors.email?.message}><TextInput type="email" {...form.register("email")} /></Field>
          <Field label="Password" error={form.formState.errors.password?.message}><TextInput type="password" {...form.register("password")} /></Field>
          <Field label="Phone" error={form.formState.errors.phone?.message}><TextInput {...form.register("phone")} /></Field>
          <Field label="Role" error={form.formState.errors.role?.message}>
            <Select {...form.register("role")}>
              {(user?.role === "platform_admin"
                ? ["tenant_admin", "command_admin", "station_admin", "dispatcher", "officer", "auditor"]
                : user?.role === "tenant_admin"
                  ? ["command_admin", "station_admin", "dispatcher", "officer", "auditor"]
                  : user?.role === "command_admin"
                    ? ["station_admin", "dispatcher", "officer"]
                    : ["dispatcher", "officer"]).map((role) => (
                <option key={role} value={role}>{ROLE_LABELS[role as keyof typeof ROLE_LABELS]}</option>
              ))}
            </Select>
          </Field>
          {selectedRole === "command_admin" ? (
            <Field label="Command area" error={form.formState.errors.commandId?.message}>
              <Select {...form.register("commandId")}>
                <option value="">Select</option>
                {commands.data?.data.map((command) => (
                  <option key={command.id} value={command.id}>{command.name}</option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Station" error={form.formState.errors.stationId?.message}>
            <Select {...form.register("stationId")}>
              <option value="">Command-wide</option>
              {stations.data?.data.map((station) => <option key={station.id} value={station.id}>{station.code}</option>)}
            </Select>
          </Field>
          <Field label="Unit" error={form.formState.errors.unitId?.message}>
            <Select {...form.register("unitId")}>
              <option value="">None</option>
              {units.data?.data.map((unit) => <option key={unit.id} value={unit.id}>{unit.callSign}</option>)}
            </Select>
          </Field>
          <div className="md:col-span-3">
            <Button type="submit" variant="primary" disabled={create.isPending}>Create user</Button>
            {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          </div>
        </form>
      ) : null}
    </section>
  );
}

function OfficerPanel({
  row,
  commands,
  stations,
  units,
  activity,
  canManage,
  notice,
  onAssign,
  onReset,
}: {
  row: UserRow;
  commands: CommandRecord[];
  stations: StationRecord[];
  units: UnitRecord[];
  activity: Array<{ id: string; action: string; createdAt: string }>;
  canManage: boolean;
  notice: string | null;
  onAssign: (values: { role: string; commandId: string | null; stationId: string | null; unitId: string | null }) => void;
  onReset: () => void;
}) {
  const [role, setRole] = useState(row.role);
  const [commandId, setCommandId] = useState(row.commandId ?? "");
  const [stationId, setStationId] = useState(row.stationId ?? "");
  const [unitId, setUnitId] = useState(row.unitId ?? "");
  const permissions = isRole(role) ? permissionsFor(role) : [];
  return (
    <div className="grid gap-3 border border-line bg-white p-3 lg:grid-cols-2">
      <div className="space-y-2">
        <p className="text-sm font-medium">{row.fullName}</p>
        <p className="text-xs text-muted">Permissions follow the role. They are not edited separately.</p>
        <p className="text-xs text-muted">{permissions.join(", ") || "No extra permissions."}</p>
        {canManage ? (
          <div className="grid gap-2 md:grid-cols-2">
            <Field label="Role">
              <Select value={role} onChange={(event) => setRole(event.target.value as UserRow["role"])}>
                {["command_admin", "station_admin", "dispatcher", "officer", "auditor"].map((item) => (
                  <option key={item} value={item}>{ROLE_LABELS[item as keyof typeof ROLE_LABELS]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Command">
              <Select value={commandId} onChange={(event) => setCommandId(event.target.value)}>
                <option value="">None</option>
                {commands.map((command) => <option key={command.id} value={command.id}>{command.name}</option>)}
              </Select>
            </Field>
            <Field label="Station">
              <Select value={stationId} onChange={(event) => setStationId(event.target.value)}>
                <option value="">None</option>
                {stations.map((station) => <option key={station.id} value={station.id}>{station.code}{station.isSimulated ? " · Demo" : ""}</option>)}
              </Select>
            </Field>
            <Field label="Unit">
              <Select value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                <option value="">None</option>
                {units.filter((unit) => !stationId || unit.stationId === stationId).map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.callSign}{unit.isSimulated ? " · Demo unit" : ""}</option>
                ))}
              </Select>
            </Field>
            <div className="flex gap-2 md:col-span-2">
              <Button type="button" variant="primary" onClick={() => onAssign({ role, commandId: commandId || null, stationId: stationId || null, unitId: unitId || null })}>Save assignment</Button>
              <Button type="button" onClick={onReset}>Reset credentials</Button>
            </div>
          </div>
        ) : null}
        {notice ? <p className="text-sm">{notice}</p> : null}
      </div>
      <div>
        <h3 className="text-xs font-semibold uppercase text-muted">Activity</h3>
        <ul className="mt-1 text-sm">
          {activity.map((item) => <li key={item.id}>{formatWhen(item.createdAt)} · {item.action}</li>)}
          {activity.length === 0 ? <li className="text-muted">No activity recorded.</li> : null}
        </ul>
      </div>
    </div>
  );
}

function isRole(value: string): value is RoleKey {
  return value in ROLE_LABELS;
}

export function AuditPage() {
  const audit = useQuery({
    queryKey: ["audit"],
    queryFn: () => api<{ data: Array<{ id: string; action: string; entityType: string; createdAt: string; actor: { fullName: string } | null }> }>("/api/v1/audit"),
  });
  return (
    <section className="p-4">
      {audit.isLoading ? <LoadingLine>Loading audit log…</LoadingLine> : null}
      {audit.isError ? <ErrorLine error={audit.error}>The audit log could not be loaded.</ErrorLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Actor</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Record</th>
            </tr>
          </thead>
          <tbody>
            {audit.data?.data.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-3 py-2 whitespace-nowrap">{formatWhen(row.createdAt)}</td>
                <td className="px-3 py-2">{row.actor?.fullName ?? "System"}</td>
                <td className="px-3 py-2">{row.action}</td>
                <td className="px-3 py-2">{row.entityType}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(audit.data?.data.length ?? 0) === 0 && !audit.isLoading ? <EmptyLine>No audit events yet.</EmptyLine> : null}
      </Panel>
    </section>
  );
}

type Contact = { id: string; name: string; phone: string; relationship: string };

export function AccountPage() {
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["public-config"], queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config") });
  const contacts = useQuery({
    queryKey: ["contacts"],
    queryFn: () => api<{ data: Contact[] }>("/api/v1/emergency-contacts"),
    enabled: can(user, "contacts:manage_own"),
  });
  const form = useForm<z.infer<typeof emergencyContactSchema>>({ resolver: zodResolver(emergencyContactSchema) });
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (values: z.infer<typeof emergencyContactSchema>) => api("/api/v1/emergency-contacts", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: () => {
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Could not save the contact."),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/v1/emergency-contacts/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["contacts"] }),
  });

  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex min-h-14 items-center justify-between bg-navy-900 px-4 text-sm text-white">
        <BrandMark href="/" label={config.data?.data.appName ?? BRAND.name} />
        <button
          type="button"
          onClick={() => {
            void fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" }).then(() => {
              clear();
              window.location.assign("/");
            });
          }}
        >
          Sign out
        </button>
      </header>
      <Notice config={config.data?.data} />
      <main className="mx-auto max-w-xl space-y-3 p-4">
        <h1 className="text-base font-semibold">Account</h1>
        <p className="text-sm">{user?.fullName} · {user?.email}</p>
        {can(user, "contacts:manage_own") ? (
          <section className="border border-line bg-white p-3">
            <h2 className="text-sm font-semibold">Emergency contacts</h2>
            <ul className="mt-2 divide-y divide-line text-sm">
              {(contacts.data?.data ?? []).map((contact) => (
                <li key={contact.id} className="flex items-center justify-between py-2">
                  <span>{contact.name} · {contact.relationship} · {contact.phone}</span>
                  <button type="button" className="text-blue" onClick={() => remove.mutate(contact.id)}>Remove</button>
                </li>
              ))}
            </ul>
            {(contacts.data?.data.length ?? 0) === 0 ? <p className="py-2 text-sm text-muted">No saved contacts.</p> : null}
            <form className="mt-3 grid gap-2" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
              <Field label="Name" error={form.formState.errors.name?.message}><TextInput {...form.register("name")} /></Field>
              <Field label="Phone" error={form.formState.errors.phone?.message}><TextInput {...form.register("phone")} /></Field>
              <Field label="Relationship" error={form.formState.errors.relationship?.message}><TextInput {...form.register("relationship")} /></Field>
              <Button type="submit" variant="primary" disabled={create.isPending}>Save contact</Button>
              {error ? <p className="text-sm text-danger">{error}</p> : null}
            </form>
          </section>
        ) : (
          <p className="text-sm text-muted">Emergency contacts are available on citizen accounts.</p>
        )}
      </main>
    </div>
  );
}

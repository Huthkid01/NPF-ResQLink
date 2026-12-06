import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CONTRACT_STATUSES } from "@resqlink/shared";
import { ApiError, api, apiText } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";
import { formatWhen } from "../../lib/format";
import { Button, EmptyLine, ErrorLine, Field, LoadingLine, Select, TextInput } from "../../components/ui";

function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="overflow-x-auto border border-line bg-white">
      {title ? <h2 className="border-b border-line px-3 py-2 text-sm font-semibold">{title}</h2> : null}
      {children}
    </section>
  );
}

function Bars({ rows }: { rows: Array<{ key: string; count: number }> }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  if (rows.length === 0) return <EmptyLine>No incidents in this range.</EmptyLine>;
  return (
    <table className="w-full text-left text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-line">
            <td className="w-40 px-3 py-1.5">{row.key}</td>
            <td className="px-3 py-1.5">
              <span className="inline-block h-2 bg-navy-800" style={{ width: `${Math.max(4, (row.count / max) * 100)}%` }} />
            </td>
            <td className="w-16 px-3 py-1.5 text-right">{row.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Cohort = {
  total: number;
  byCategory: Array<{ key: string; count: number }>;
  bySeverity: Array<{ key: string; count: number }>;
  byStation: Array<{ key: string; count: number }>;
  byJurisdiction: Array<{ key: string; count: number }>;
  acknowledgement: { meanMinutes: number | null; samples: number };
  assignment: { meanMinutes: number | null; samples: number };
  arrival: { meanMinutes: number | null; samples: number };
  resolution: { meanMinutes: number | null; samples: number };
  falseAlarms: number;
  falseAlarmRate: number | null;
  cancelled: number;
};

type Report = {
  range: { from: string | null; to: string | null };
  scope: string;
  countsComplete: boolean;
  incidentCount: number;
  simulated: Cohort;
  operational: Cohort;
  units: { simulated: { total: number; utilized: number; rate: number | null }; operational: { total: number; utilized: number; rate: number | null } };
  falseAlarmRule: string;
};

function minutes(value: { meanMinutes: number | null; samples: number }) {
  return value.meanMinutes == null ? "—" : `${value.meanMinutes} min (${value.samples})`;
}

function CohortBlock({ title, cohort, units }: { title: string; cohort: Cohort; units: { total: number; utilized: number; rate: number | null } }) {
  return (
    <div className="space-y-3">
      <Panel title={title}>
        <dl className="grid grid-cols-2 text-sm">
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Incidents</dt><dd>{cohort.total}</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">False alarm rate</dt><dd>{cohort.falseAlarmRate == null ? "—" : `${cohort.falseAlarmRate}%`} ({cohort.falseAlarms})</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Cancelled</dt><dd>{cohort.cancelled}</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Unit utilization</dt><dd>{units.rate == null ? "—" : `${units.rate}%`} ({units.utilized}/{units.total})</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Acknowledge</dt><dd>{minutes(cohort.acknowledgement)}</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Assign</dt><dd>{minutes(cohort.assignment)}</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Arrival</dt><dd>{minutes(cohort.arrival)}</dd></div>
          <div className="border-t border-line px-3 py-2"><dt className="text-muted">Resolve</dt><dd>{minutes(cohort.resolution)}</dd></div>
        </dl>
      </Panel>
      <Panel title="Category"><Bars rows={cohort.byCategory} /></Panel>
      <Panel title="Severity"><Bars rows={cohort.bySeverity} /></Panel>
      <Panel title="Station"><Bars rows={cohort.byStation} /></Panel>
      <Panel title="Jurisdiction"><Bars rows={cohort.byJurisdiction} /></Panel>
    </div>
  );
}

export function AnalyticsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const user = useAuthStore((state) => state.user);
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => api<{ data: Array<{ id: string; name: string }> }>("/api/v1/tenants"),
    enabled: user?.role === "platform_admin",
    retry: false,
  });
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (tenantId) query.set("tenantId", tenantId);
  const suffix = query.size ? `?${query.toString()}` : "";
  const report = useQuery({
    queryKey: ["operations-report", suffix],
    queryFn: () => api<{ data: Report }>(`/api/v1/analytics/operations${suffix}`),
  });

  async function exportCsv() {
    try {
      const csv = await apiText(`/api/v1/analytics/operations.csv${suffix}`);
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "resqlink-operations.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "The export was not created.");
    }
  }

  const data = report.data?.data;
  return (
    <section className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-2 border border-line bg-white p-3">
        <Field label="From"><TextInput type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="To"><TextInput type="date" value={to} onChange={(event) => setTo(event.target.value)} /></Field>
        {tenants.data ? (
          <Field label="Tenant">
            <Select value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
              <option value="">All authorized</option>
              {tenants.data.data.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
            </Select>
          </Field>
        ) : null}
        <Button type="button" onClick={() => void exportCsv()}>Export CSV</Button>
      </div>
      <p className="text-xs text-muted">Simulated demo statistics and operational statistics are separate. The export has no citizen GPS, phone, or description fields. {data?.falseAlarmRule}</p>
      {data && !data.countsComplete ? <p className="text-xs text-muted">Incident counts include the full date range. Time averages use the latest 5,000 incidents in each group.</p> : null}
      {report.isLoading ? <LoadingLine>Loading reports…</LoadingLine> : null}
      {report.isError ? <ErrorLine error={report.error}>Reports could not be loaded.</ErrorLine> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {data ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <CohortBlock title="Simulated demo statistics" cohort={data.simulated} units={data.units.simulated} />
          <CohortBlock title="Operational statistics" cohort={data.operational} units={data.units.operational} />
        </div>
      ) : null}
    </section>
  );
}

type Overview = {
  tenants: Array<{ status: string; count: number }>;
  staffUsers: number;
  stations: number;
  units: number;
  incidents: { simulated: number; operational: number };
  health: { database: string; postgis: string; redis: string; queueFailed: number; simulationMode: boolean; emailGateway: string; smsGateway: string };
};

export function PlatformOverviewPage() {
  const overview = useQuery({ queryKey: ["platform-overview"], queryFn: () => api<{ data: Overview }>("/api/v1/platform/overview") });
  const data = overview.data?.data;
  return (
    <section className="space-y-3 p-4">
      <p className="text-sm text-muted">SaaS Super Admin. Police tenant administrators manage their own stations, units, and users. This area does not show citizen GPS history.</p>
      {overview.isLoading ? <LoadingLine>Loading platform figures…</LoadingLine> : null}
      {overview.isError ? <ErrorLine error={overview.error}>Platform figures could not be loaded.</ErrorLine> : null}
      {data ? (
        <Panel>
          <table className="w-full text-left text-sm">
            <tbody>
              <tr className="border-t border-line"><td className="px-3 py-2">Tenants</td><td className="px-3 py-2">{data.tenants.map((row) => `${row.status} ${row.count}`).join(" · ") || "None"}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Staff accounts</td><td className="px-3 py-2">{data.staffUsers}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Stations / units</td><td className="px-3 py-2">{data.stations} / {data.units}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Simulated incidents</td><td className="px-3 py-2">{data.incidents.simulated}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Operational incidents</td><td className="px-3 py-2">{data.incidents.operational}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Database / PostGIS / Redis</td><td className="px-3 py-2">{data.health.database} / {data.health.postgis} / {data.health.redis}</td></tr>
              <tr className="border-t border-line"><td className="px-3 py-2">Server simulation mode</td><td className="px-3 py-2">{data.health.simulationMode ? "On. New reports are demo records." : "Off."}</td></tr>
            </tbody>
          </table>
        </Panel>
      ) : null}
      <div className="flex flex-wrap gap-2 text-sm">
        <Link className="text-blue" to="/app/platform/tenants">Tenants</Link>
        <Link className="text-blue" to="/app/platform/commands">Commands</Link>
        <Link className="text-blue" to="/app/stations">Stations</Link>
        <Link className="text-blue" to="/app/users">Users</Link>
        <Link className="text-blue" to="/app/analytics">Analytics</Link>
        <Link className="text-blue" to="/app/audit">Audit</Link>
      </div>
    </section>
  );
}

type TenantListRow = {
  id: string;
  name: string;
  slug: string;
  region: string;
  status: string;
  settings: { simulationMode: boolean; sosEnabled?: boolean; contractStatus?: string } | null;
  counts: { users: number; stations: number; incidents: number };
};

export function PlatformTenantsPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => api<{ data: TenantListRow[] }>("/api/v1/tenants") });
  const [draft, setDraft] = useState({ name: "", slug: "", region: "" });
  const create = useMutation({
    mutationFn: () => api("/api/v1/tenants", { method: "POST", body: JSON.stringify(draft) }),
    onSuccess: () => {
      setDraft({ name: "", slug: "", region: "" });
      void queryClient.invalidateQueries({ queryKey: ["tenants"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "The tenant was not created."),
  });
  return (
    <section className="space-y-3 p-4">
      <p className="text-sm text-muted">A new tenant starts in trial and simulation mode. Reports reach a tenant only after it is active. No payment provider is connected.</p>
      {tenants.isLoading ? <LoadingLine>Loading tenants…</LoadingLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Tenant</th>
              <th className="px-3 py-2 font-medium">Jurisdiction</th>
              <th className="px-3 py-2 font-medium">Access</th>
              <th className="px-3 py-2 font-medium">Contract</th>
              <th className="px-3 py-2 font-medium">Usage</th>
            </tr>
          </thead>
          <tbody>
            {(tenants.data?.data ?? []).map((tenant) => (
              <tr key={tenant.id} className="border-t border-line">
                <td className="px-3 py-2"><button type="button" className="text-blue" onClick={() => setSelectedId(tenant.id)}>{tenant.name}</button><div className="text-xs text-muted">{tenant.slug}</div></td>
                <td className="px-3 py-2">{tenant.region}</td>
                <td className="px-3 py-2">{tenant.status}</td>
                <td className="px-3 py-2">{tenant.settings?.contractStatus ?? "—"}{tenant.settings?.simulationMode ? " · Demo data" : ""}</td>
                <td className="px-3 py-2">{tenant.counts.users} users · {tenant.counts.stations} stations · {tenant.counts.incidents} incidents</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {selectedId ? <TenantEditor tenantId={selectedId} /> : null}
      <form className="grid gap-3 border border-line bg-white p-3 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <Field label="Name"><TextInput value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
        <Field label="Slug"><TextInput value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} /></Field>
        <Field label="Jurisdiction"><TextInput value={draft.region} onChange={(event) => setDraft({ ...draft, region: event.target.value })} /></Field>
        <div className="md:col-span-3"><Button type="submit" variant="primary" disabled={create.isPending}>Create tenant</Button>{error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}</div>
      </form>
    </section>
  );
}

type TenantDetail = {
  id: string;
  name: string;
  region: string;
  status: string;
  settings: {
    simulationMode: boolean;
    sosEnabled: boolean;
    escalationMinutes: number;
    supportPhone: string | null;
    brandingName: string | null;
    contractStatus: string;
    contractReference: string | null;
    contractStartsOn: string | null;
    contractEndsOn: string | null;
    contractNotes: string | null;
  } | null;
  usage: { users: number; stations: number; units: number; simulatedIncidents: number; operationalIncidents: number };
  administrators: Array<{ id: string; fullName: string; email: string; status: string }>;
};

function TenantEditor({ tenantId }: { tenantId: string }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ["platform-tenant", tenantId],
    queryFn: () => api<{ data: TenantDetail }>(`/api/v1/platform/tenants/${tenantId}`),
  });
  const tenant = detail.data?.data;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["platform-tenant", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["tenants"] });
  };
  const [profile, setProfile] = useState<{ name: string; region: string } | null>(null);
  const [features, setFeatures] = useState<{ sosEnabled: boolean; escalationMinutes: number; supportPhone: string; simulationMode: boolean } | null>(null);
  const [contract, setContract] = useState<{ contractStatus: string; contractReference: string; contractStartsOn: string; contractEndsOn: string; contractNotes: string } | null>(null);
  const [admin, setAdmin] = useState({ fullName: "", email: "", password: "", phone: "" });
  const currentProfile = profile ?? (tenant ? { name: tenant.name, region: tenant.region } : null);
  const currentFeatures = features ?? (tenant?.settings ? { sosEnabled: tenant.settings.sosEnabled, escalationMinutes: tenant.settings.escalationMinutes, supportPhone: tenant.settings.supportPhone ?? "", simulationMode: tenant.settings.simulationMode } : null);
  const currentContract = contract ?? (tenant?.settings ? {
    contractStatus: tenant.settings.contractStatus,
    contractReference: tenant.settings.contractReference ?? "",
    contractStartsOn: tenant.settings.contractStartsOn?.slice(0, 10) ?? "",
    contractEndsOn: tenant.settings.contractEndsOn?.slice(0, 10) ?? "",
    contractNotes: tenant.settings.contractNotes ?? "",
  } : null);

  async function send(path: string, method: string, body?: unknown) {
    try {
      await api(path, { method, body: body ? JSON.stringify(body) : undefined });
      setError(null);
      refresh();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "The change was not saved.");
    }
  }

  if (detail.isLoading) return <LoadingLine>Loading tenant…</LoadingLine>;
  if (!tenant || !currentProfile || !currentFeatures || !currentContract) return <ErrorLine error={detail.error}>Tenant could not be loaded.</ErrorLine>;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => { event.preventDefault(); void send(`/api/v1/platform/tenants/${tenantId}`, "PATCH", currentProfile); }}>
        <h2 className="text-sm font-semibold">Tenant and jurisdiction</h2>
        <Field label="Name"><TextInput value={currentProfile.name} onChange={(event) => setProfile({ ...currentProfile, name: event.target.value })} /></Field>
        <Field label="Jurisdiction"><TextInput value={currentProfile.region} onChange={(event) => setProfile({ ...currentProfile, region: event.target.value })} /></Field>
        <p className="text-xs text-muted">Usage: {tenant.usage.users} users, {tenant.usage.stations} stations, {tenant.usage.units} units, {tenant.usage.simulatedIncidents} simulated incidents, {tenant.usage.operationalIncidents} operational incidents.</p>
        <div className="flex gap-2">
          <Button type="submit" variant="primary">Save profile</Button>
          <Button type="button" onClick={() => void send(`/api/v1/platform/tenants/${tenantId}/${tenant.status === "active" ? "suspend" : "activate"}`, "POST")}>{tenant.status === "active" ? "Suspend access" : "Activate access"}</Button>
        </div>
      </form>
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => { event.preventDefault(); void send(`/api/v1/platform/tenants/${tenantId}/features`, "PATCH", currentFeatures); }}>
        <h2 className="text-sm font-semibold">Features</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={currentFeatures.sosEnabled} onChange={(event) => setFeatures({ ...currentFeatures, sosEnabled: event.target.checked })} /> Emergency reporting for this tenant</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={currentFeatures.simulationMode} onChange={(event) => setFeatures({ ...currentFeatures, simulationMode: event.target.checked })} /> Tenant simulation flag</label>
        <p className="text-xs text-muted">While the server simulation mode is on, new reports remain demo records even if this flag is off.</p>
        <Field label="Escalation minutes"><TextInput type="number" value={currentFeatures.escalationMinutes} onChange={(event) => setFeatures({ ...currentFeatures, escalationMinutes: Number(event.target.value) })} /></Field>
        <Field label="Support phone"><TextInput value={currentFeatures.supportPhone} onChange={(event) => setFeatures({ ...currentFeatures, supportPhone: event.target.value })} /></Field>
        <Button type="submit" variant="primary">Save features</Button>
      </form>
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => { event.preventDefault(); void send(`/api/v1/platform/tenants/${tenantId}/contract`, "PATCH", currentContract); }}>
        <h2 className="text-sm font-semibold">Contract</h2>
        <p className="text-xs text-muted">Stored contract status only. No billing provider is connected.</p>
        <Field label="Status">
          <Select value={currentContract.contractStatus} onChange={(event) => setContract({ ...currentContract, contractStatus: event.target.value })}>
            {CONTRACT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </Select>
        </Field>
        <Field label="Reference"><TextInput value={currentContract.contractReference} onChange={(event) => setContract({ ...currentContract, contractReference: event.target.value })} /></Field>
        <Field label="Starts"><TextInput type="date" value={currentContract.contractStartsOn} onChange={(event) => setContract({ ...currentContract, contractStartsOn: event.target.value })} /></Field>
        <Field label="Ends"><TextInput type="date" value={currentContract.contractEndsOn} onChange={(event) => setContract({ ...currentContract, contractEndsOn: event.target.value })} /></Field>
        <Field label="Notes"><TextInput value={currentContract.contractNotes} onChange={(event) => setContract({ ...currentContract, contractNotes: event.target.value })} /></Field>
        <Button type="submit" variant="primary">Save contract</Button>
      </form>
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => { event.preventDefault(); void send(`/api/v1/platform/tenants/${tenantId}/administrators`, "POST", admin); }}>
        <h2 className="text-sm font-semibold">Tenant administrators</h2>
        <ul className="text-sm">{tenant.administrators.map((person) => <li key={person.id}>{person.fullName} · {person.email} · {person.status}</li>)}</ul>
        {tenant.administrators.length === 0 ? <p className="text-sm text-muted">No tenant administrator yet.</p> : null}
        <Field label="Name"><TextInput value={admin.fullName} onChange={(event) => setAdmin({ ...admin, fullName: event.target.value })} /></Field>
        <Field label="Email"><TextInput value={admin.email} onChange={(event) => setAdmin({ ...admin, email: event.target.value })} /></Field>
        <Field label="Password"><TextInput type="password" value={admin.password} onChange={(event) => setAdmin({ ...admin, password: event.target.value })} /></Field>
        <Button type="submit" variant="primary">Assign tenant administrator</Button>
      </form>
      {error ? <p className="text-sm text-danger lg:col-span-2">{error}</p> : null}
    </div>
  );
}

export function PlatformCommandsPage() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const commands = useQuery({
    queryKey: ["platform-commands"],
    queryFn: () => api<{ data: Array<{ id: string; name: string; code: string; type: string; stations: number; tenant: { name: string; region: string } }> }>("/api/v1/platform/commands"),
  });
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => api<{ data: Array<{ id: string; name: string }> }>("/api/v1/tenants") });
  const [draft, setDraft] = useState({ tenantId: "", name: "", code: "", type: "area" });
  const create = useMutation({
    mutationFn: () => api("/api/v1/platform/commands", { method: "POST", body: JSON.stringify(draft) }),
    onSuccess: () => {
      setDraft({ tenantId: "", name: "", code: "", type: "area" });
      void queryClient.invalidateQueries({ queryKey: ["platform-commands"] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "The command was not created."),
  });
  return (
    <section className="space-y-3 p-4">
      {commands.isLoading ? <LoadingLine>Loading commands…</LoadingLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Command</th><th className="px-3 py-2 font-medium">Tenant</th><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Stations</th></tr></thead>
          <tbody>
            {(commands.data?.data ?? []).map((command) => (
              <tr key={command.id} className="border-t border-line">
                <td className="px-3 py-2">{command.name}<div className="text-xs text-muted">{command.code}</div></td>
                <td className="px-3 py-2">{command.tenant.name}<div className="text-xs text-muted">{command.tenant.region}</div></td>
                <td className="px-3 py-2">{command.type}</td>
                <td className="px-3 py-2">{command.stations}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <form className="grid gap-3 border border-line bg-white p-3 md:grid-cols-4" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <Field label="Tenant"><Select value={draft.tenantId} onChange={(event) => setDraft({ ...draft, tenantId: event.target.value })}><option value="">Select</option>{tenants.data?.data.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}</Select></Field>
        <Field label="Name"><TextInput value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
        <Field label="Code"><TextInput value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value })} /></Field>
        <Field label="Type"><Select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}><option value="state">State</option><option value="area">Area</option><option value="division">Division</option></Select></Field>
        <div className="md:col-span-4"><Button type="submit" variant="primary" disabled={create.isPending}>Add command</Button>{error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}</div>
      </form>
    </section>
  );
}

export function PlatformRolesPage() {
  const roles = useQuery({
    queryKey: ["platform-roles"],
    queryFn: () => api<{ data: Array<{ key: string; label: string; permissions: string[] }>; meta: { note: string } }>("/api/v1/platform/roles"),
  });
  return (
    <section className="space-y-3 p-4">
      <p className="text-sm text-muted">{roles.data?.meta.note} Tenant administrators cannot open this catalog.</p>
      {roles.isLoading ? <LoadingLine>Loading roles…</LoadingLine> : null}
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Role</th><th className="px-3 py-2 font-medium">Permissions</th></tr></thead>
          <tbody>
            {(roles.data?.data ?? []).map((role) => (
              <tr key={role.key} className="border-t border-line align-top">
                <td className="px-3 py-2 whitespace-nowrap">{role.label}</td>
                <td className="px-3 py-2 text-xs">{role.permissions.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

export function PlatformContractsPage() {
  const contracts = useQuery({
    queryKey: ["platform-contracts"],
    queryFn: () => api<{ data: Array<{ id: string; name: string; region: string; status: string; settings: { contractStatus: string; contractReference: string | null; contractStartsOn: string | null; contractEndsOn: string | null } | null }>; meta: { billingProvider: string } }>("/api/v1/platform/contracts"),
  });
  return (
    <section className="space-y-3 p-4">
      <p className="text-sm text-muted">Billing provider: {contracts.data?.meta.billingProvider ?? "not_configured"}. Edit a contract from the tenant record.</p>
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Tenant</th><th className="px-3 py-2 font-medium">Access</th><th className="px-3 py-2 font-medium">Contract</th><th className="px-3 py-2 font-medium">Reference</th><th className="px-3 py-2 font-medium">Term</th></tr></thead>
          <tbody>
            {(contracts.data?.data ?? []).map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-3 py-2"><Link className="text-blue" to="/app/platform/tenants">{row.name}</Link><div className="text-xs text-muted">{row.region}</div></td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2">{row.settings?.contractStatus ?? "—"}</td>
                <td className="px-3 py-2">{row.settings?.contractReference ?? "—"}</td>
                <td className="px-3 py-2">{row.settings?.contractStartsOn ?? "—"} – {row.settings?.contractEndsOn ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

export function PlatformConfigPage() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const config = useQuery({
    queryKey: ["platform-config"],
    queryFn: () => api<{ data: { maintenanceMessage: string; supportContact: string; simulationMode: boolean; emailGateway: string; smsGateway: string; commandIntegration: { description: string } } }>("/api/v1/platform/configuration"),
  });
  const [draft, setDraft] = useState<{ maintenanceMessage: string; supportContact: string } | null>(null);
  const current = draft ?? (config.data ? { maintenanceMessage: config.data.data.maintenanceMessage, supportContact: config.data.data.supportContact } : null);
  const save = useMutation({
    mutationFn: () => api("/api/v1/platform/configuration", { method: "PATCH", body: JSON.stringify(current) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform-config"] }),
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Configuration was not saved."),
  });
  return (
    <section className="space-y-3 p-4">
      {config.isLoading ? <LoadingLine>Loading configuration…</LoadingLine> : null}
      {config.data && current ? (
        <form className="max-w-xl space-y-2 border border-line bg-white p-3" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <Field label="Maintenance message"><TextInput value={current.maintenanceMessage} onChange={(event) => setDraft({ ...current, maintenanceMessage: event.target.value })} /></Field>
          <Field label="Support contact"><TextInput value={current.supportContact} onChange={(event) => setDraft({ ...current, supportContact: event.target.value })} /></Field>
          <p className="text-xs text-muted">Server simulation mode is {config.data.data.simulationMode ? "on" : "off"} and is set by server configuration, not this form.</p>
          <p className="text-xs text-muted">Email {config.data.data.emailGateway}. SMS {config.data.data.smsGateway}. {config.data.data.commandIntegration.description}</p>
          <Button type="submit" variant="primary" disabled={save.isPending}>Save configuration</Button>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </form>
      ) : null}
    </section>
  );
}

export function PlatformNotificationsPage() {
  const monitor = useQuery({
    queryKey: ["platform-notifications"],
    queryFn: () => api<{ data: { byChannel: Array<{ channel: string; count: number }>; externalUndelivered: number; recent: Array<{ id: string; type: string; channel: string; tenant: string; createdAt: string; deliveryStatus: string; failureReason: string | null; deliveredAt: string | null }> }; meta: { emailGateway: string; smsGateway: string; webPush: string; acknowledgement: string } }>("/api/v1/platform/notifications"),
  });
  const data = monitor.data?.data;
  return (
    <section className="space-y-3 p-4">
      <p className="text-sm text-muted">Message bodies are omitted. Email is {monitor.data?.meta.emailGateway ?? "not_configured"}. SMS is {monitor.data?.meta.smsGateway ?? "not_configured"}. Web Push is {monitor.data?.meta.webPush ?? "not_configured"}.</p>
      <p className="text-sm text-muted">{monitor.data?.meta.acknowledgement ?? "A published dashboard alert is not a dispatcher acknowledgement."}</p>
      {data ? <p className="text-sm">External messages not accepted by a provider: {data.externalUndelivered}</p> : null}
      <Panel title="By channel"><Bars rows={(data?.byChannel ?? []).map((row) => ({ key: row.channel, count: row.count }))} /></Panel>
      <Panel>
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Time</th><th className="px-3 py-2 font-medium">Tenant</th><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Channel</th><th className="px-3 py-2 font-medium">Result</th></tr></thead>
          <tbody>
            {(data?.recent ?? []).map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-3 py-2">{formatWhen(row.createdAt)}</td>
                <td className="px-3 py-2">{row.tenant}</td>
                <td className="px-3 py-2">{row.type}</td>
                <td className="px-3 py-2">{row.channel}</td>
                <td className="px-3 py-2">{row.deliveryStatus === "failed" ? row.failureReason ?? "Failed" : row.deliveryStatus === "published" && row.channel !== "in_app" && row.deliveredAt ? `Provider accepted ${formatWhen(row.deliveredAt)}` : row.deliveryStatus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

export function PlatformHealthPage() {
  const health = useQuery({
    queryKey: ["platform-health"],
    queryFn: () => api<{ data: Record<string, unknown> }>("/api/v1/platform/health"),
    refetchInterval: 15_000,
  });
  const data = health.data?.data;
  return (
    <section className="space-y-3 p-4">
      {health.isLoading ? <LoadingLine>Checking services…</LoadingLine> : null}
      {health.isError ? <ErrorLine error={health.error}>System health could not be loaded.</ErrorLine> : null}
      {data ? (
        <dl className="grid max-w-3xl grid-cols-[220px_1fr] border border-line bg-white text-sm">
          {Object.entries(data).map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="border-t border-line px-3 py-2 text-muted">{key}</dt>
              <dd className="border-t border-line px-3 py-2">{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

export function PlatformSupportPage() {
  const [reference, setReference] = useState("");
  const [email, setEmail] = useState("");
  const [incident, setIncident] = useState<Record<string, unknown> | null>(null);
  const [account, setAccount] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function findIncident(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await api<{ data: Record<string, unknown> }>(`/api/v1/platform/support/incident?reference=${encodeURIComponent(reference)}`);
      setIncident(result.data);
      setError(null);
    } catch (reason) {
      setIncident(null);
      setError(reason instanceof ApiError ? reason.message : "Lookup failed.");
    }
  }

  async function findUser(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await api<{ data: Record<string, unknown> }>(`/api/v1/platform/support/user?email=${encodeURIComponent(email)}`);
      setAccount(result.data);
      setError(null);
    } catch (reason) {
      setAccount(null);
      setError(reason instanceof ApiError ? reason.message : "Lookup failed.");
    }
  }

  return (
    <section className="grid gap-3 p-4 lg:grid-cols-2">
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => void findIncident(event)}>
        <h2 className="text-sm font-semibold">Incident reference</h2>
        <p className="text-xs text-muted">Returns status, tenant, station, and unit. GPS, phone, and description are not included. The lookup is audited.</p>
        <Field label="Reference"><TextInput value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
        <Button type="submit" variant="primary">Look up</Button>
        {incident ? <pre className="overflow-auto text-xs">{JSON.stringify(incident, null, 2)}</pre> : null}
      </form>
      <form className="space-y-2 border border-line bg-white p-3" onSubmit={(event) => void findUser(event)}>
        <h2 className="text-sm font-semibold">Account email</h2>
        <Field label="Email"><TextInput value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Button type="submit" variant="primary">Look up</Button>
        {account ? <pre className="overflow-auto text-xs">{JSON.stringify(account, null, 2)}</pre> : null}
      </form>
      {error ? <p className="text-sm text-danger lg:col-span-2">{error}</p> : null}
    </section>
  );
}

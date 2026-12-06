import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  CITIZEN_STATUS_LABELS,
  INCIDENT_CATEGORY_LABELS,
  cancellationAllowed,
  interpretGeolocationError,
  positionFromGps,
  referencesMatch,
  shouldShareLocation,
  submissionFailure,
} from "@resqlink/shared";
import { ApiError, api } from "../../lib/api";
import { formatWhen } from "../../lib/format";
import type { Incident, PublicConfig } from "../../lib/types";
import { OpsMap } from "../../components/map/OpsMap";
import { TextInput } from "../../components/ui";
import { AlertShell } from "./AlertShell";

type ShareState = "starting" | "on" | "paused" | "denied" | "unavailable" | "off";

export function TrackPage() {
  const { token = "" } = useParams();
  const [params] = useSearchParams();
  const justSent = params.get("sent") === "1";
  const silent = params.get("silent") === "1";
  const again = params.get("again") === "1";
  const queryClient = useQueryClient();
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
  });
  const incident = useQuery({
    queryKey: ["track", token],
    queryFn: () => api<{ data: Incident; meta: { simulationMode: boolean } }>(`/api/v1/incidents/track/${token}`),
    enabled: token.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => (query.state.data ? 5000 : false),
  });
  const record = incident.data?.data;
  const [share, setShare] = useState<ShareState>("starting");
  const [lastSuccess, setLastSuccess] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [typedReference, setTypedReference] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const stopRef = useRef(false);
  const userStopped = useRef(false);
  const watchRef = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const wsReady = useRef(false);

  useEffect(() => {
    if (!token) return;
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socketRef.current = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "track", token }));
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { type?: string; recordedAt?: string };
      if (message.type === "ready") wsReady.current = true;
      if (message.type === "incident.updated" || message.type === "incident.created") {
        void queryClient.invalidateQueries({ queryKey: ["track", token] });
      }
      if (message.type === "location.saved" && message.recordedAt) {
        setLastSuccess(message.recordedAt);
        setShareError(null);
      }
    };
    socket.onclose = () => {
      wsReady.current = false;
    };
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [token, queryClient]);

  useEffect(() => {
    if (userStopped.current) return;
    const closed = record != null && (record.status === "resolved" || record.status === "cancelled");
    if (closed) {
      setShare("off");
      return;
    }
    if (!navigator.geolocation) {
      setShare("unavailable");
      return;
    }
    let watchId = 0;
    let lastSent: { at: number } | null = null;
    stopRef.current = false;

    const deliver = async (coords: { latitude: number; longitude: number; accuracyMeters?: number; recordedAt: string }) => {
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN && wsReady.current) {
        const outcome = await new Promise<"saved" | "error" | "timeout">((resolve) => {
          const timer = window.setTimeout(() => {
            socket.removeEventListener("message", onMessage);
            resolve("timeout");
          }, 4000);
          const onMessage = (event: MessageEvent) => {
            const message = JSON.parse(String(event.data)) as { type?: string };
            if (message.type !== "location.saved" && message.type !== "location.error") return;
            window.clearTimeout(timer);
            socket.removeEventListener("message", onMessage);
            resolve(message.type === "location.saved" ? "saved" : "error");
          };
          socket.addEventListener("message", onMessage);
          socket.send(JSON.stringify({ type: "location", token, ...coords }));
        });
        if (outcome === "saved") return true;
        if (outcome === "timeout") return false;
      }
      await api(`/api/v1/incidents/track/${token}/location`, { method: "POST", body: JSON.stringify(coords) });
      return true;
    };

    const start = () => {
      if (stopRef.current || document.hidden) return;
      watchId = navigator.geolocation.watchPosition(
        (reading) => {
          if (stopRef.current) return;
          const next = positionFromGps({
            latitude: reading.coords.latitude,
            longitude: reading.coords.longitude,
            accuracy: reading.coords.accuracy,
            timestamp: reading.timestamp,
          });
          if (!next) return;
          setShare("on");
          if (!shouldShareLocation(lastSent, Date.now())) return;
          lastSent = { at: Date.now() };
          void deliver(next)
            .then((saved) => {
              if (!saved) {
                setShareError("That location update was not confirmed. The next update will be sent when it is due.");
                return;
              }
              setLastSuccess(next.recordedAt);
              setShareError(null);
            })
            .catch((error: unknown) => {
              const status = error instanceof ApiError ? error.status : null;
              setShareError(submissionFailure(status).message);
            });
        },
        (error) => {
          const access = interpretGeolocationError(error.code);
          setShare(access === "denied" ? "denied" : "unavailable");
        },
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
      );
      watchRef.current = watchId;
    };

    const onVisibility = () => {
      if (document.hidden) {
        navigator.geolocation.clearWatch(watchId);
        if (!stopRef.current) setShare("paused");
        return;
      }
      start();
    };

    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopRef.current = true;
      navigator.geolocation.clearWatch(watchId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [token, record?.status]);

  const cancel = useMutation({
    mutationFn: () =>
      api(`/api/v1/incidents/track/${token}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reference: typedReference, reason: "false_alarm" }),
      }),
    onSuccess: () => {
      setCancelError(null);
      setCancelOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["track", token] });
    },
    onError: (error) => {
      setCancelError(error instanceof ApiError ? error.message : submissionFailure(null).message);
    },
  });

  const discreet = silent || record?.discreet === true;
  const shareText = {
    starting: "Starting location sharing…",
    on: "Sharing this page's GPS position.",
    paused: "Paused while this page is in the background. Updates resume when you return. Closing the browser stops sharing.",
    denied: "Location permission was denied. GPS is not being sent.",
    unavailable: "GPS is not available. No position is being sent.",
    off: "Location sharing is off.",
  }[share];

  return (
    <AlertShell title="Track a report">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative h-[38vh] min-h-[200px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
          {record ? (
            <div className="absolute inset-0">
              <OpsMap
                bare
                height="100%"
                center={[record.lastLatitude ?? record.latitude, record.lastLongitude ?? record.longitude]}
                points={[{
                  id: record.id,
                  lat: record.lastLatitude ?? record.latitude,
                  lng: record.lastLongitude ?? record.longitude,
                  color: "#FF3B4A",
                  label: "Last known location",
                }]}
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-white/60">The map appears when a report is loaded.</div>
          )}
        </div>
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#101735] px-4 py-5 sm:px-8 lg:w-[420px] lg:flex-none xl:w-[460px]">
          {incident.isPending && !incident.isError ? <p className="text-sm text-white/70">Loading report status…</p> : null}
          {incident.isError ? (
            <p className="rounded-2xl border border-[#FF3B4A] px-3 py-2 text-sm text-white/85">
              {incident.error instanceof ApiError && incident.error.status < 500
                ? incident.error.message
                : "The report status could not be loaded. Do not assume a station received it."}
            </p>
          ) : null}
          {record ? (
            <>
              {justSent ? (
                <section className="rounded-2xl border border-white/10 bg-[#12182e] px-3 py-3 text-sm">
                  <p className="font-semibold">{again ? "This attempt was already stored." : "Report stored"}</p>
                  <p className="mt-1 text-white/75">
                    Reference {record.reference}. {config.data?.data.simulationMode !== false ? "This is a simulation. No live police command was contacted." : "Keep this page open for status updates."}
                  </p>
                </section>
              ) : null}
              <section className="rounded-2xl border border-white/10 bg-[#12182e]">
                <div className="border-b border-white/10 px-3 py-3">
                  <p className="text-xs text-white/50">Reference</p>
                  <h1 className="text-lg font-semibold">{record.reference}</h1>
                  {discreet ? <p className="mt-1 text-xs text-white/50">Silent report. This screen does not hide the browser.</p> : null}
                  <p className="mt-2 text-sm font-medium">{CITIZEN_STATUS_LABELS[record.status]}</p>
                </div>
                <dl className="grid grid-cols-[120px_1fr] gap-y-2 px-3 py-3 text-sm">
                  <dt className="text-white/50">Type</dt>
                  <dd>{INCIDENT_CATEGORY_LABELS[record.category]}</dd>
                  <dt className="text-white/50">Station</dt>
                  <dd>{record.station?.name ?? "Waiting for a station"}</dd>
                  <dt className="text-white/50">Station phone</dt>
                  <dd>{record.station?.phone ?? "Not listed"}</dd>
                  <dt className="text-white/50">Unit</dt>
                  <dd>{record.assignments[0]?.unit.callSign ?? "Not yet assigned"}</dd>
                  <dt className="text-white/50">Updated</dt>
                  <dd>{formatWhen(record.updatedAt)}</dd>
                </dl>
              </section>
              <section className="rounded-2xl border border-white/10 bg-[#12182e] px-3 py-3 text-sm">
                <h2 className="font-semibold">Live location</h2>
                <p className="mt-1 text-white/80">{shareText}</p>
                <p className="mt-2 text-white/55">Last successful update: {lastSuccess ? formatWhen(lastSuccess) : record.lastLocationAt ? formatWhen(record.lastLocationAt) : "None yet"}</p>
                {shareError ? <p className="mt-2 text-[#FF8A93]">{shareError}</p> : null}
                {share !== "off" ? (
                  <button type="button" className="mt-3 h-9 rounded-full border border-white/20 px-3 text-sm" onClick={() => { userStopped.current = true; stopRef.current = true; navigator.geolocation.clearWatch(watchRef.current); setShare("off"); }}>
                    Stop sharing
                  </button>
                ) : null}
                <p className="mt-3 text-xs text-white/45">Updates are sent about every 15 seconds through the private tracking session, over the open connection when it is ready and over HTTPS otherwise. Nothing is sent after this page closes.</p>
              </section>
              {cancellationAllowed(record.status) ? (
                <section className="rounded-2xl border border-white/10 bg-[#12182e] px-3 py-3">
                  <button type="button" className="text-sm text-white/80" onClick={() => setCancelOpen((open) => !open)}>
                    Report a false alarm
                  </button>
                  {cancelOpen ? (
                    <form
                      className="mt-3 space-y-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        setCancelError(null);
                        if (!referencesMatch(record.reference, typedReference)) {
                          setCancelError("Type the report reference exactly.");
                          return;
                        }
                        cancel.mutate();
                      }}
                    >
                      <p className="text-sm text-white/75">Type {record.reference} to cancel this report. This does not call a station.</p>
                      <label className="block text-xs text-white/60">
                        Report reference
                        <TextInput value={typedReference} onChange={(event) => setTypedReference(event.target.value)} autoComplete="off" className="mt-1 !border-white/15 !bg-[#0c1228] !text-white" />
                      </label>
                      {cancelError ? <p className="text-sm text-[#FF8A93]">{cancelError}</p> : null}
                      <button type="submit" className="h-10 rounded-full px-4 text-sm font-medium text-white disabled:opacity-50" style={{ background: "#FF3B4A" }} disabled={cancel.isPending}>
                        {cancel.isPending ? "Cancelling…" : "Cancel this report"}
                      </button>
                    </form>
                  ) : null}
                </section>
              ) : (
                <p className="text-sm text-white/60">
                  This report can no longer be cancelled here{record.station?.phone ? `. Station phone: ${record.station.phone}` : "."}
                </p>
              )}
              <Link to="/report?kind=sos" className="text-sm text-white/80">Back to emergency reporting</Link>
            </>
          ) : null}
        </main>
      </div>
    </AlertShell>
  );
}

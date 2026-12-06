import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  CRIME_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_SEVERITY_LABELS,
  OTHER_EMERGENCY_CATEGORIES,
  beginAttempt,
  interpretGeolocationError,
  isConfirmedAttempt,
  locationStatusText,
  positionFromGps,
  severityChoices,
  severityForCategory,
  sosSchema,
  submissionFailure,
  type CapturedPosition,
  type IncidentCategory,
  type IncidentSeverity,
  type LocationAccess,
} from "@resqlink/shared";
import { MapPin, X } from "lucide-react";
import { ApiError, api } from "../../lib/api";
import { OpsMap } from "../../components/map/OpsMap";
import { Select, TextArea, TextInput } from "../../components/ui";
import type { PublicConfig } from "../../lib/types";
import { brandingDisclaimer } from "../../branding";
import { clearAttempt, readAttempt, writeAttempt } from "./attempt";
import { ALERT_SOS, AlertShell } from "./AlertShell";

const MAP_CAMERA = { latitude: 9.082, longitude: 8.6753 };
const SOS = ALERT_SOS;

type SosResponse = {
  data: {
    trackingToken: string | null;
    alreadyReceived: boolean;
    incident: { reference: string };
    simulation: boolean;
  };
};

export function ReportPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const kind = params.get("kind") === "crime" ? "crime" : params.get("kind") === "other" ? "other" : "sos";
  const silent = params.get("silent") === "1";
  const choices = kind === "crime" ? CRIME_CATEGORIES : kind === "other" ? OTHER_EMERGENCY_CATEGORIES : null;
  const [category, setCategory] = useState<IncidentCategory | null>(kind === "sos" ? "sos" : null);
  const [access, setAccess] = useState<LocationAccess>("unknown");
  const [position, setPosition] = useState<CapturedPosition | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const [phone, setPhone] = useState("");
  const [description, setDescription] = useState("");
  const [landmark, setLandmark] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [addressNote, setAddressNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stored = readAttempt();
  const confirmed = isConfirmedAttempt(stored) ? stored : null;
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
    retry: false,
  });

  useEffect(() => {
    setFailure(null);
    if (kind === "sos") {
      setCategory("sos");
      setSeverity(null);
      requestGps();
      return;
    }
    setCategory(null);
    setSeverity(null);
    // Switching report type starts a fresh category choice and, for SOS, a location request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  function requestGps() {
    if (!navigator.geolocation) {
      setAccess("unavailable");
      setPosition((current) => (current?.source === "gps" ? null : current));
      return;
    }
    setAccess("requesting");
    navigator.geolocation.getCurrentPosition(
      (reading) => {
        const next = positionFromGps({
          latitude: reading.coords.latitude,
          longitude: reading.coords.longitude,
          accuracy: reading.coords.accuracy,
          timestamp: reading.timestamp,
        });
        if (!next) {
          setAccess("unavailable");
          return;
        }
        setPosition(next);
        setAccess("granted");
        setPinMode(false);
        void describeFix(next);
      },
      (error) => {
        setAccess(interpretGeolocationError(error.code));
        setPosition((current) => (current?.source === "gps" ? null : current));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  async function describeFix(fix: CapturedPosition) {
    if (fix.source !== "gps") {
      setAddressNote(null);
      return;
    }
    try {
      const result = await api<{ data: { formatted: string; distanceMeters: number | null } | null }>(
        `/api/v1/public/address?latitude=${fix.latitude}&longitude=${fix.longitude}`,
      );
      if (!result.data) {
        setAddressNote("No street address was found for this GPS fix. The coordinates above are what will be sent.");
        return;
      }
      setLandmark((current) => (current.trim() ? current : result.data?.formatted ?? current));
      const distance = result.data.distanceMeters;
      setAddressNote(
        distance != null && distance > 30
          ? `Nearest address is about ${Math.round(distance)} m from the GPS fix. The report keeps the GPS coordinates.`
          : "Street address from the GPS fix. The report keeps those coordinates.",
      );
    } catch (error) {
      setAddressNote(
        error instanceof ApiError && error.code === "GEOCODING_NOT_CONFIGURED"
          ? "The GPS coordinates are the location. Add a Geoapify key on the server to look up a street address."
          : "The street address was not looked up. The GPS coordinates are still the location that will be sent.",
      );
    }
  }

  function placePin(latitude: number, longitude: number) {
    setPosition({
      latitude,
      longitude,
      recordedAt: new Date().toISOString(),
      source: "pin",
    });
    setPinMode(true);
    setAddressNote(null);
  }

  function cancelSend() {
    abortRef.current?.abort();
  }

  async function submit() {
    if (!category || !position || pending || phone.trim().length < 7) return;
    setFailure(null);
    const current = readAttempt();
    const attempt = current && !current.reference ? { ...current, silent } : beginAttempt(null, silent);
    writeAttempt(attempt);
    const payload = {
      category,
      phone,
      description,
      addressText: landmark,
      latitude: position.latitude,
      longitude: position.longitude,
      accuracyMeters: position.accuracyMeters,
      recordedAt: position.recordedAt,
      severity: severity ?? severityForCategory(category),
      discreet: silent,
      clientRequestId: attempt.clientRequestId,
    };
    const parsed = sosSchema.safeParse(payload);
    if (!parsed.success) {
      setFailure(submissionFailure(400).message);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setPending(true);
    try {
      const result = await api<SosResponse>("/api/v1/incidents/sos", {
        method: "POST",
        body: JSON.stringify(parsed.data),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!result.data.trackingToken) {
        setFailure(`This attempt was already stored as ${result.data.incident.reference}. It was not sent again. The private tracking link from the first confirmation was not returned.`);
        writeAttempt({ ...attempt, reference: result.data.incident.reference, trackingToken: null });
        return;
      }
      writeAttempt({
        clientRequestId: attempt.clientRequestId,
        reference: result.data.incident.reference,
        trackingToken: result.data.trackingToken,
        silent,
      });
      navigate(`/track/${result.data.trackingToken}?sent=1${silent ? "&silent=1" : ""}${result.data.alreadyReceived ? "&again=1" : ""}`);
    } catch (error) {
      if (controller.signal.aborted) {
        setFailure("Send was stopped on this page. Do not assume a station received it.");
        return;
      }
      const status = error instanceof ApiError ? error.status : null;
      setFailure(submissionFailure(status).message);
    } finally {
      abortRef.current = null;
      setPending(false);
    }
  }

  const selectedSeverity = category ? severity ?? severityForCategory(category) : null;
  const phoneReady = phone.trim().length >= 7;
  const canSend = Boolean(category && position && phoneReady && !pending && !confirmed);
  const showMap = Boolean(position || pinMode);
  const header = pending
    ? "Sending report"
    : !category
      ? "Choose a type"
      : !position
        ? "Share location"
        : silent
          ? "Silent SOS"
          : "Emergency SOS";
  const honesty = config.data?.data.simulationMode
    ? "Simulation only. This does not contact the Nigeria Police Force or a live command."
    : config.data?.data
      ? "Not operational for live dispatch. No authorized police command connection is configured."
      : brandingDisclaimer();

  const sendButton = (
    <button
      type="button"
      className="relative -mt-7 flex h-16 w-16 items-center justify-center rounded-full text-sm font-semibold text-white shadow-lg disabled:cursor-not-allowed disabled:opacity-40"
      style={{ background: SOS }}
      disabled={!canSend}
      aria-label={pending ? "Sending report" : "Send emergency report"}
      onClick={() => void submit()}
    >
      {pending ? "…" : "SOS"}
    </button>
  );

  return (
    <AlertShell title={header} sos={sendButton}>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {choices && !category ? (
            <div className="grid h-full content-start gap-2 overflow-y-auto px-4 py-4 sm:grid-cols-2 sm:px-8 lg:grid-cols-3 lg:px-10 xl:grid-cols-4">
              <p className="text-sm text-white/70 sm:col-span-2 lg:col-span-3 xl:col-span-4">Choose one. The SOS button stays off until a location and phone number are entered.</p>
              {choices.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="h-12 rounded-2xl border border-white/10 bg-[#12182e] px-4 text-left text-sm font-medium"
                  onClick={() => { setCategory(item); requestGps(); }}
                >
                  {INCIDENT_CATEGORY_LABELS[item]}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <div className="relative h-[38vh] min-h-[200px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
                {showMap ? (
                  <div className="absolute inset-0">
                    <OpsMap
                      bare
                      height="100%"
                      center={[position?.latitude ?? MAP_CAMERA.latitude, position?.longitude ?? MAP_CAMERA.longitude]}
                      points={position ? [{ id: "you", lat: position.latitude, lng: position.longitude, color: silent ? "#0D1857" : SOS, label: position.source === "gps" ? "GPS fix" : "Map pin", radius: 9 }] : []}
                      onPick={pinMode || access !== "granted" ? (latitude, longitude) => placePin(latitude, longitude) : undefined}
                    />
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#12182e] text-white/80">
                      <MapPin size={28} strokeWidth={1.75} />
                    </span>
                    <p className="mt-4 text-sm leading-6 text-white/80">{locationStatusText(access, position)}</p>
                    <p className="mt-2 text-xs leading-5 text-white/50">The map stays hidden until a GPS reading or a pin exists.</p>
                  </div>
                )}
              </div>

              {pending ? (
                <div className="absolute inset-0 z-20 flex flex-col items-center bg-[#060922] px-6 pt-8">
                  <p className="text-sm font-semibold tracking-wide" style={{ color: SOS }}>Sending report</p>
                  <div className="relative mt-8 flex h-56 w-56 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ background: SOS }} />
                    <span className="absolute inset-8 animate-ping rounded-full opacity-50 [animation-delay:180ms]" style={{ background: SOS }} />
                    <span className="relative flex h-28 w-28 items-center justify-center rounded-full text-2xl font-semibold text-white" style={{ background: SOS }}>SOS</span>
                  </div>
                  <div className="mt-6 w-full max-w-md rounded-2xl border border-white/10 bg-[#12182e] p-4 text-sm">
                    <p className="text-xs text-white/50">This report</p>
                    <p className="mt-1 font-medium">{category ? INCIDENT_CATEGORY_LABELS[category] : "Emergency"}</p>
                    <p className="mt-2 text-xs leading-5 text-white/70">
                      Sending stores this report. It does not place a call to 112. A station has not confirmed it until the tracking page opens.
                    </p>
                  </div>
                  <button type="button" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold" style={{ color: SOS }} onClick={cancelSend}>
                    <X size={16} strokeWidth={2} />
                    Cancel
                  </button>
                </div>
              ) : (
                <section className="relative z-10 -mt-3 min-h-0 flex-1 overflow-y-auto rounded-t-3xl bg-[#101735] px-4 pb-6 pt-3 sm:px-8 lg:mt-0 lg:w-[400px] lg:flex-none lg:rounded-none xl:w-[440px]">
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
                  {failure ? (
                    <div className="mb-3 rounded-2xl border border-[#FF3B4A] px-3 py-2 text-sm">
                      <p className="font-medium" style={{ color: SOS }}>Not confirmed</p>
                      <p className="mt-1 text-white/80">{failure}</p>
                    </div>
                  ) : null}
                  {confirmed ? (
                    <div className="mb-3 rounded-2xl border border-white/10 bg-[#12182e] px-3 py-3 text-sm">
                      <p>You already have report {confirmed.reference}.</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link to={`/track/${confirmed.trackingToken}`} className="inline-flex h-9 items-center rounded-full bg-white px-3 text-sm font-medium text-[#060922]">Open it</Link>
                        <button type="button" className="h-9 rounded-full border border-white/20 px-3 text-sm" onClick={() => { clearAttempt(); window.location.reload(); }}>This is a different emergency</button>
                      </div>
                    </div>
                  ) : null}
                  <p className="text-xs font-medium uppercase tracking-wide text-white/45">This report</p>
                  <p className="mt-1 text-base font-semibold">{category ? INCIDENT_CATEGORY_LABELS[category] : "Emergency"}{silent ? " · Silent" : ""}</p>
                  <p className="mt-1 text-xs leading-5 text-white/65">{position ? locationStatusText(access, position) : locationStatusText(access, null)}</p>
                  {position ? (
                    <p className="mt-1 text-xs text-white/45">
                      {position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}
                      {position.source === "gps" && position.accuracyMeters != null ? ` · about ${Math.round(position.accuracyMeters)} m` : ""}
                    </p>
                  ) : null}
                  {addressNote ? <p className="mt-1 text-xs leading-5 text-white/70">{addressNote}</p> : null}

                  <label className="mt-3 block text-xs text-white/60">
                    Phone number
                    <TextInput inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 !border-white/15 !bg-[#12182e] !text-white" />
                  </label>
                  {!phoneReady ? <p className="mt-1 text-xs text-white/50">SOS stays off until this number has at least 7 characters and a location exists.</p> : null}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="h-9 rounded-full bg-white px-3 text-sm font-medium text-[#060922]" onClick={requestGps}>
                      {access === "requesting" ? "Waiting for GPS…" : "Use my location"}
                    </button>
                    <button type="button" className="h-9 rounded-full border border-white/20 px-3 text-sm" onClick={() => setPinMode(true)}>Place a pin</button>
                  </div>
                  {showMap && !position ? <p className="mt-2 text-xs text-white/55">This map is not your location until you tap it.</p> : null}
                  {pinMode && position ? <p className="mt-2 text-xs text-white/55">Tap the map to move the pin. A moved pin replaces the GPS reading.</p> : null}

                  <button type="button" className="mt-3 text-sm text-white/80" onClick={() => setDetailsOpen((open) => !open)}>
                    {detailsOpen ? "Hide details" : "Add details"}
                  </button>
                  {detailsOpen && category ? (
                    <div className="mt-3 space-y-3">
                      {kind === "sos" ? (
                        <label className="block text-xs text-white/60">
                          What is happening
                          <Select value={category} onChange={(event) => { setCategory(event.target.value as IncidentCategory); setSeverity(null); }} className="mt-1 !border-white/15 !bg-[#12182e] !text-white">
                            <option value="sos">Emergency SOS</option>
                            {[...CRIME_CATEGORIES, ...OTHER_EMERGENCY_CATEGORIES].map((item) => (
                              <option key={item} value={item}>{INCIDENT_CATEGORY_LABELS[item]}</option>
                            ))}
                          </Select>
                        </label>
                      ) : (
                        <button type="button" className="text-sm text-white/80" onClick={() => setCategory(null)}>Choose a different type</button>
                      )}
                      <label className="block text-xs text-white/60">
                        Severity
                        <Select value={selectedSeverity ?? ""} onChange={(event) => setSeverity(event.target.value as IncidentSeverity)} className="mt-1 !border-white/15 !bg-[#12182e] !text-white">
                          {severityChoices(category).map((item) => (
                            <option key={item} value={item}>{INCIDENT_SEVERITY_LABELS[item]}</option>
                          ))}
                        </Select>
                      </label>
                      <label className="block text-xs text-white/60">
                        Landmark or address
                        <TextInput value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="Nearest junction, building, or street" className="mt-1 !border-white/15 !bg-[#12182e] !text-white placeholder:!text-white/35" />
                      </label>
                      <label className="block text-xs text-white/60">
                        Details for the station, optional
                        <TextArea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 !border-white/15 !bg-[#12182e] !text-white" />
                      </label>
                    </div>
                  ) : null}

                  <p className="mt-3 text-xs leading-5 text-white/55">
                    <strong className="font-semibold text-white/80">In case of immediate danger, call 112.</strong> This page does not place that call.
                  </p>
                  <p className="mt-2 text-[11px] leading-4 text-white/40">{honesty}</p>
                </section>
              )}
            </div>
          )}
        </div>
    </AlertShell>
  );
}

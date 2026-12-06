import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { interpretGeolocationError, type LocationAccess } from "@resqlink/shared";
import { ApiError, api } from "../../lib/api";
import { BRAND, brandingDisclaimer } from "../../branding";
import { OpsMap } from "../../components/map/OpsMap";
import { TextInput } from "../../components/ui";
import { AlertShell } from "./AlertShell";
import { CitizenShell } from "./CitizenShell";

type NearestStation = {
  name: string;
  code: string;
  address: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  isSimulated: boolean;
};

export function AboutPage() {
  return (
    <CitizenShell>
      <article className="flex flex-1 flex-col bg-white">
        <header className="border-b border-line px-5 py-6 sm:px-8 lg:px-10">
          <h1 className="text-2xl font-semibold text-ink">About {BRAND.name}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink">{BRAND.description}</p>
        </header>
        <div className="grid gap-4 px-5 py-5 text-sm leading-6 text-ink sm:px-8 lg:grid-cols-2 lg:px-10">
          <p>{brandingDisclaimer()}</p>
          <p>
            Citizens report from the browser. Command staff and officers use the signed-in desks to see stored reports, stations, and response units. While simulation mode is on, those records are practice data and no live police command is contacted.
          </p>
          <p>
            <a className="font-medium text-blue" href={BRAND.publicSite}>Nigeria Police Force public website</a>
          </p>
        </div>
      </article>
    </CitizenShell>
  );
}

export function ServicesPage() {
  const items = [
    ["Emergency SOS", "Send a location and phone number. The report is stored only after the confirmation page says so.", "/report?kind=sos"],
    ["Report a crime", "Choose a crime category, then send the same location report.", "/report?kind=crime"],
    ["Other emergency", "Medical, fire, road, and other categories use the same form.", "/report?kind=other"],
    ["Track a report", "Open the private tracking link from the confirmation page.", "/track"],
    ["Nearest station", "Look up the nearest active station from a GPS fix or a pin you place.", "/nearest"],
  ] as const;
  return (
    <CitizenShell>
      <article className="flex flex-1 flex-col bg-white">
        <header className="border-b border-line px-5 py-6 sm:px-8 lg:px-10">
          <h1 className="text-2xl font-semibold text-ink">Services</h1>
        </header>
        <ul className="divide-y divide-line">
          {items.map(([title, text, to]) => (
            <li key={to}>
              <Link className="grid gap-1 px-5 py-4 hover:bg-canvas sm:px-8 lg:grid-cols-[minmax(0,16rem)_1fr] lg:items-center lg:gap-8 lg:px-10" to={to}>
                <span className="text-sm font-semibold text-ink">{title}</span>
                <span className="text-sm leading-6 text-muted">{text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </article>
    </CitizenShell>
  );
}

export function FaqsPage() {
  const items = [
    ["Does this contact the Nigeria Police Force?", "No. The notice on each page states when the service is a simulation. A stored report is not the same as a dispatcher receiving a call."],
    ["What if I can phone for help?", "Call 112 if you are in immediate danger. This website does not place that call."],
    ["Why is Send disabled?", "A report needs a GPS reading or a pin you place. The map stays hidden until one of those exists."],
    ["What is Silent SOS?", "The same report on a quieter screen. It does not hide the browser or keep tracking after you leave."],
    ["How do I check a report later?", "Use the private tracking link from the confirmation page. A reference number alone is not enough."],
  ];
  return (
    <CitizenShell>
      <article className="flex flex-1 flex-col bg-white">
        <header className="border-b border-line px-5 py-6 sm:px-8 lg:px-10">
          <h1 className="text-2xl font-semibold text-ink">FAQs</h1>
        </header>
        <div className="divide-y divide-line">
          {items.map(([question, answer]) => (
            <details key={question} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-semibold text-ink sm:px-8 lg:px-10 [&::-webkit-details-marker]:hidden">
                {question}
                <span className="shrink-0 text-lg leading-none text-muted group-open:hidden" aria-hidden="true">+</span>
                <span className="hidden shrink-0 text-lg leading-none text-muted group-open:inline" aria-hidden="true">−</span>
              </summary>
              <p className="px-5 pb-4 text-sm leading-6 text-muted sm:px-8 lg:px-10">{answer}</p>
            </details>
          ))}
        </div>
      </article>
    </CitizenShell>
  );
}

export function ContactPage() {
  return (
    <AlertShell title="Contact">
      <article className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <p className="text-sm leading-6 text-white/80">
          In immediate danger, call 112. This page does not place that call, and it does not send a message to a police command.
        </p>
        <p className="mt-3 text-sm leading-6 text-white/80">
          Email delivery is not configured for this service, so there is no contact form. Use the public Force website for official Nigeria Police Force information.
        </p>
        <p className="mt-4 text-sm">
          <a className="text-white underline" href={BRAND.publicSite}>Nigeria Police Force public website</a>
        </p>
        <p className="mt-6 text-sm">
          <Link className="inline-flex h-10 items-center rounded-full px-4 font-medium text-white" style={{ background: "#FF3B4A" }} to="/report?kind=sos">Emergency SOS</Link>
        </p>
      </article>
    </AlertShell>
  );
}

export function SafetyPage() {
  const tips = [
    "If you can make a call, use 112. This service does not replace it.",
    "Move to a safer place when you can, then send the report.",
    "Allow location access, or place a pin and add a landmark.",
    "Stay on the confirmation page only while it is safe. Closing it stops live location updates.",
    "Share the tracking link only with people who should see the report.",
  ];
  return (
    <AlertShell title="Safety tips">
      <article className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:px-10">
        <ol className="mx-auto grid max-w-5xl gap-3 md:grid-cols-2">
          {tips.map((tip, index) => (
            <li key={tip} className="rounded-2xl border border-white/10 bg-[#12182e] px-4 py-4 text-sm leading-6 text-white/85">
              <span className="mb-2 block text-xs font-semibold text-[#FF3B4A]">{index + 1}</span>
              {tip}
            </li>
          ))}
        </ol>
      </article>
    </AlertShell>
  );
}

export function TrackLookupPage() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function openReport(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    const fromLink = trimmed.match(/track\/([^/?#]+)/)?.[1];
    const token = fromLink ? decodeURIComponent(fromLink) : trimmed;
    if (token.length < 20) {
      setError("Paste the private tracking link from the confirmation page. A reference number is not enough.");
      return;
    }
    navigate(`/track/${encodeURIComponent(token)}`);
  }

  return (
    <AlertShell title="Track a report">
      <article className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-start overflow-y-auto px-4 py-6 sm:px-8 lg:max-w-2xl lg:justify-center">
        <p className="text-sm leading-6 text-white/75">
          Paste the full tracking link or the private code from the confirmation page. This page does not look up a report from a reference number.
        </p>
        <form className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#12182e] p-4" onSubmit={openReport}>
          <label className="block text-xs text-white/60">
            Tracking link
            <TextInput value={value} onChange={(event) => setValue(event.target.value)} placeholder="https://…/track/…" className="mt-1 !border-white/15 !bg-[#0c1228] !text-white placeholder:!text-white/35" />
          </label>
          {error ? <p className="text-sm text-[#FF8A93]">{error}</p> : null}
          <button type="submit" className="h-10 rounded-full px-4 text-sm font-medium text-white" style={{ background: "#FF3B4A" }}>Open report</button>
        </form>
      </article>
    </AlertShell>
  );
}

export function NearestStationPage() {
  const [access, setAccess] = useState<LocationAccess>("unknown");
  const [position, setPosition] = useState<{ latitude: number; longitude: number; source: "gps" | "pin" } | null>(null);
  const [station, setStation] = useState<NearestStation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function lookup(latitude: number, longitude: number, source: "gps" | "pin") {
    setPending(true);
    setMessage(null);
    setStation(null);
    setPosition({ latitude, longitude, source });
    try {
      const result = await api<{ data: NearestStation | null }>(`/api/v1/public/nearest-station?latitude=${latitude}&longitude=${longitude}`);
      if (!result.data) {
        setMessage("No active station is available for that location.");
        return;
      }
      setStation(result.data);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "The nearest station could not be loaded. No station has been chosen.");
    } finally {
      setPending(false);
    }
  }

  function useGps() {
    if (!navigator.geolocation) {
      setAccess("unavailable");
      setMessage("This browser cannot provide a location.");
      return;
    }
    setAccess("requesting");
    navigator.geolocation.getCurrentPosition(
      (reading) => {
        setAccess("granted");
        void lookup(reading.coords.latitude, reading.coords.longitude, "gps");
      },
      (error) => {
        setAccess(interpretGeolocationError(error.code));
        setMessage("GPS was not captured. No station was chosen.");
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  return (
    <AlertShell title="Nearest station">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative h-[38vh] min-h-[200px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
          {station && position ? (
            <div className="absolute inset-0">
              <OpsMap
                bare
                height="100%"
                center={[position.latitude, position.longitude]}
                points={[
                  { id: "you", lat: position.latitude, lng: position.longitude, color: "#FF3B4A", label: "Your GPS fix", radius: 8 },
                  { id: "station", lat: station.latitude, lng: station.longitude, color: "#E6B325", label: station.isSimulated ? `Demo station · ${station.code}` : station.code, radius: 7 },
                ]}
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-white/60">The map appears after a location is looked up.</div>
          )}
        </div>
        <article className="min-h-0 flex-1 overflow-y-auto bg-[#101735] px-4 py-5 sm:px-8 lg:w-[400px] lg:flex-none xl:w-[440px]">
          <p className="text-sm leading-6 text-white/75">
            This looks up the nearest active station that can receive a simulated report. It does not dispatch a unit.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="h-10 rounded-full bg-white px-4 text-sm font-medium text-[#060922]" onClick={useGps}>{access === "requesting" || pending ? "Looking up…" : "Use my location"}</button>
          </div>
          {message ? <p className="mt-3 text-sm text-white/85">{message}</p> : null}
          {station && position ? (
            <section className="mt-4 rounded-2xl border border-white/10 bg-[#12182e] px-4 py-3">
              <p className="text-sm font-semibold">{station.name}</p>
              <p className="text-sm text-white/65">
                {station.code} · {(station.distanceMeters / 1000).toFixed(1)} km
                {station.isSimulated ? " · Demo station" : ""}
                {" · Looked up from device GPS"}
              </p>
              <p className="mt-1 text-sm text-white/85">{station.address}</p>
            </section>
          ) : null}
        </article>
      </div>
    </AlertShell>
  );
}

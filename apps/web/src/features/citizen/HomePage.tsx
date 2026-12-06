import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { isConfirmedAttempt } from "@resqlink/shared";
import { FileWarning, MapPinned, Search, Siren } from "lucide-react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";
import { BRAND } from "../../branding";
import { CitizenShell } from "./CitizenShell";
import { readAttempt } from "./attempt";

type Contact = { id: string; name: string; phone: string; relationship: string };

const ACTIONS = [
  { to: "/report?kind=crime", title: "Report a Crime", text: "File a report for a security incident.", icon: FileWarning },
  { to: "/report?kind=other", title: "Report Other Emergency", text: "Get help for other emergencies.", icon: Siren },
  { to: "/track", title: "Track Your Report", text: "Check a report with its private tracking link.", icon: Search },
  { to: "/nearest", title: "Find Nearest Station", text: "Locate the nearest station from your GPS fix.", icon: MapPinned },
];

const STEPS = [
  "If you can make a call, also use 112. This page does not place that call.",
  "Press Trigger Emergency SOS, or choose a crime or other emergency.",
  "Allow location access, or place a pin if GPS is unavailable.",
  "Stay on the confirmation page while it is safe. Location updates stop when that page is closed.",
];

export function HomePage() {
  const user = useAuthStore((state) => state.user);
  const attempt = readAttempt();
  const openReport = isConfirmedAttempt(attempt) ? attempt : null;
  const contacts = useQuery({
    queryKey: ["emergency-contacts"],
    queryFn: () => api<{ data: Contact[] }>("/api/v1/emergency-contacts"),
    enabled: user?.role === "citizen",
  });

  return (
    <CitizenShell>
      <div className="flex flex-1 flex-col bg-white">
      <section className="relative min-h-[32rem] overflow-hidden bg-navy-900 lg:min-h-[28rem]">
        <img src="/assets/hero-officers.jpg" alt="" className="absolute inset-0 h-full w-full object-cover object-[72%_center]" />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-900 via-navy-900/75 to-navy-900/15 lg:bg-gradient-to-r lg:from-navy-900 lg:via-navy-900/55 lg:to-transparent" />
        <div className="relative flex min-h-[32rem] items-end px-5 pb-8 pt-16 text-white lg:min-h-[28rem] lg:items-center lg:px-10 lg:py-10">
          <div className="max-w-xl">
            <h1 className="text-4xl font-semibold leading-none">NPF <span className="text-gold">ResQLink</span></h1>
            <p className="mt-2 text-lg leading-6">{BRAND.description}</p>
            <p className="mt-3 max-w-md text-sm leading-5 text-slate-200">
              Report an emergency from this browser. A report is stored only after the confirmation page says so. Nothing needs to be installed.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/report?kind=sos" className="inline-flex h-10 items-center bg-gold px-4 text-sm font-semibold text-ink hover:bg-gold-hover">
                Trigger Emergency SOS
              </Link>
              <Link to="/track" className="inline-flex h-10 items-center border border-white px-4 text-sm font-medium text-white">
                Track a Report
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="border-b border-line bg-white">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4">
          {ACTIONS.map((action) => (
            <Link key={action.to} to={action.to} className="flex items-start gap-3 border-b border-r border-line px-5 py-3 hover:bg-canvas lg:border-b-0">
              <action.icon className="mt-0.5 shrink-0 text-blue" size={18} strokeWidth={1.75} />
              <span>
                <span className="block text-sm font-semibold leading-5 text-ink">{action.title}</span>
                <span className="mt-0.5 block text-xs leading-4 text-muted">{action.text}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <div className="bg-navy-900 px-5 py-2 text-center text-sm text-white">Together for a Safer Nigeria</div>

      <main>
        {openReport ? (
          <Link to={`/track/${openReport.trackingToken}`} className="block border-b border-line bg-canvas px-5 py-3 text-sm font-medium text-ink sm:px-8 lg:px-10">
            Open current report {openReport.reference}
          </Link>
        ) : null}

        <section className="border-b border-line px-5 py-6 sm:px-8 lg:px-10">
          <h2 className="text-base font-semibold text-ink">How a report works</h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step} className="flex gap-3 text-sm leading-5 text-ink">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-navy-900 text-xs font-semibold text-white">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid lg:grid-cols-3">
          <div className="border-b border-line px-5 py-5 sm:px-8 lg:border-b-0 lg:border-r lg:px-10">
            <h2 className="text-sm font-semibold text-ink">Silent SOS</h2>
            <p className="mt-2 text-sm leading-5 text-muted">
              Silent SOS sends the same report on a quieter screen. It does not hide the browser, silence your phone, or keep tracking after you leave this page.
            </p>
            <Link className="mt-4 inline-flex h-10 items-center bg-navy-900 px-4 text-sm font-medium text-white" to="/report?kind=sos&silent=1">Open Silent SOS</Link>
          </div>
          <div className="border-b border-line px-5 py-5 sm:px-8 lg:border-b-0 lg:border-r lg:px-8">
            <h2 className="text-sm font-semibold text-ink">Emergency contacts</h2>
            {user?.role === "citizen" ? (
              <ul className="mt-2 space-y-2 text-sm">
                {contacts.isLoading ? <li className="text-muted">Loading saved contacts…</li> : null}
                {contacts.isError ? <li className="text-danger">Saved contacts could not be loaded.</li> : null}
                {contacts.data?.data.length === 0 ? <li className="text-muted">No contacts saved yet.</li> : null}
                {contacts.data?.data.map((contact) => (
                  <li key={contact.id}>
                    <span className="font-medium">{contact.name}</span>
                    <span className="text-muted"> · {contact.relationship} · {contact.phone}</span>
                  </li>
                ))}
                <li><Link className="text-blue" to="/account">Edit contacts</Link></li>
              </ul>
            ) : user ? (
              <p className="mt-2 text-sm text-muted">
                Saved emergency contacts belong to a citizen account. This signed-in account does not store them, and none are called automatically.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">
                Contacts are optional. <Link className="text-blue" to="/register">Create a citizen account</Link> to save names and numbers on this service. They are not called automatically.
              </p>
            )}
          </div>
          <div className="px-5 py-5 text-sm leading-5 text-ink sm:px-8 lg:px-8">
            <h2 className="text-sm font-semibold">Privacy</h2>
            <p className="mt-2 text-muted">
              A report stores your phone number, the location you submit, and anything you type. The tracking link is a private code, not a sequential number. Share it only with people who should see the report.
            </p>
            <p className="mt-2 text-muted">
              Live location is sent only while the confirmation page is open and you leave sharing on. Closing the browser stops it. This service does not track you in the background.
            </p>
          </div>
        </section>
      </main>
      </div>
    </CitizenShell>
  );
}

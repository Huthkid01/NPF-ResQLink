import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { Home, MapPin, Menu, Shield } from "lucide-react";
import { BRAND } from "../../branding";

export const ALERT_SOS = "#FF3B4A";

export function AlertShell({ title, children, sos }: { title: string; children: ReactNode; sos?: ReactNode }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const silent = params.get("silent") === "1";
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname, location.search]);

  const item = "flex h-12 flex-col items-center justify-center gap-0.5 text-[10px] sm:text-xs";

  return (
    <div className="flex h-screen flex-col bg-[#060922] text-white">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex min-w-0 items-center gap-2" aria-label={BRAND.name}>
          <img src={BRAND.emblem} alt="" className="h-8 w-8 object-contain" />
          <span className="hidden truncate text-sm font-semibold sm:block">{BRAND.name}</span>
        </Link>
        <p className="truncate text-sm font-semibold tracking-wide sm:text-base" style={{ color: ALERT_SOS }}>{title}</p>
        <Link to="/safety" className="shrink-0 text-white/80" aria-label="Safety tips">
          <Shield size={18} strokeWidth={1.75} />
        </Link>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {moreOpen ? (
        <div className="grid gap-1 border-t border-white/10 bg-[#101735] px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-5 lg:px-8">
          <Link className="rounded-xl px-3 py-2 hover:bg-white/5" to="/report?kind=crime">Report a crime</Link>
          <Link className="rounded-xl px-3 py-2 hover:bg-white/5" to="/report?kind=other">Other emergency</Link>
          <Link className="rounded-xl px-3 py-2 hover:bg-white/5" to={silent ? "/report?kind=sos" : "/report?kind=sos&silent=1"}>{silent ? "Standard SOS" : "Silent SOS"}</Link>
          <Link className="rounded-xl px-3 py-2 hover:bg-white/5" to="/nearest">Nearest station</Link>
          <Link className="rounded-xl px-3 py-2 hover:bg-white/5" to="/contact">Contact</Link>
        </div>
      ) : null}
      <nav className="relative z-30 grid h-[4.5rem] shrink-0 grid-cols-5 items-end border-t border-white/10 bg-[#070b22] px-2 pb-2 sm:px-6 lg:px-10">
        <NavLink to="/" end className={`${item} text-white/70`} aria-label="Home">
          <Home size={18} strokeWidth={1.75} />
          Home
        </NavLink>
        <NavLink to="/track" className={({ isActive }) => `${item} ${isActive ? "text-white" : "text-white/70"}`} aria-label="Track a report">
          <MapPin size={18} strokeWidth={1.75} />
          Track
        </NavLink>
        <div className="flex justify-center">
          {sos ?? (
            <Link
              to="/report?kind=sos"
              className="relative -mt-7 flex h-16 w-16 items-center justify-center rounded-full text-sm font-semibold text-white shadow-lg"
              style={{ background: ALERT_SOS }}
              aria-label="Emergency SOS"
            >
              SOS
            </Link>
          )}
        </div>
        <NavLink to="/safety" className={({ isActive }) => `${item} ${isActive ? "text-white" : "text-white/70"}`} aria-label="Safety tips">
          <Shield size={18} strokeWidth={1.75} />
          Safety
        </NavLink>
        <button
          type="button"
          className={`${item} ${moreOpen || location.pathname === "/nearest" || location.pathname === "/contact" ? "text-white" : "text-white/70"}`}
          aria-expanded={moreOpen}
          aria-label="More report options"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <Menu size={18} strokeWidth={1.75} />
          More
        </button>
      </nav>
    </div>
  );
}

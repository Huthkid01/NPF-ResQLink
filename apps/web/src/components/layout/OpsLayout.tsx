import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  Bell,
  Building2,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Map,
  Radio,
  ScrollText,
  Settings,
  Shield,
  Siren,
  Users,
} from "lucide-react";
import { ROLE_LABELS } from "@resqlink/shared";
import { api } from "../../lib/api";
import { can, useAuthStore } from "../../lib/auth-store";
import type { PublicConfig } from "../../lib/types";
import { BrandMark } from "../BrandMark";
import { BRAND, brandingDisclaimer } from "../../branding";
import { Notice } from "../ui";
import { NotificationMenu } from "../../features/notifications/NotificationMenu";
import { playDeskTone, useDeskStore } from "../../lib/desk";

const POLICE_OFFICE_ROLES = new Set(["officer", "dispatcher"]);

const SHARED_NAV = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, permission: "incidents:read" },
  { to: "/app/incidents", label: "Incidents", icon: Siren, permission: "incidents:read" },
  { to: "/app/map", label: "Map View", icon: Map, permission: "incidents:read" },
  { to: "/app/stations", label: "Police Stations", icon: Building2, permission: "stations:read" },
  { to: "/app/units", label: "Units Management", icon: Radio, permission: "units:read" },
  { to: "/app/analytics", label: "Reports", icon: ClipboardList, permission: "analytics:read" },
];

const COMMAND_NAV = [
  ...SHARED_NAV,
  { to: "/app/users", label: "Users", icon: Users, permission: "users:read" },
  { to: "/app/audit", label: "Audit", icon: ScrollText, permission: "audit:read" },
  { to: "/app/platform/tenants", label: "Tenants", icon: Shield, permission: "tenants:read" },
  { to: "/app/platform/commands", label: "Commands", icon: Building2, permission: "tenants:read" },
  { to: "/app/platform/roles", label: "Roles", icon: KeyRound, permission: "tenants:read" },
  { to: "/app/platform/contracts", label: "Contracts", icon: ClipboardList, permission: "tenants:read" },
  { to: "/app/platform/configuration", label: "Configuration", icon: Settings, permission: "system:read" },
  { to: "/app/platform/notifications", label: "Notifications", icon: Bell, permission: "system:read" },
  { to: "/app/platform/health", label: "Health", icon: Activity, permission: "system:read" },
  { to: "/app/platform/support", label: "Support", icon: LifeBuoy, permission: "tenants:read" },
];

const TITLES: Record<string, string> = {
  "/app": "Dashboard",
  "/app/incidents": "Incident queue",
  "/app/map": "Live map",
  "/app/units": "Response units",
  "/app/stations": "Stations",
  "/app/analytics": "Reports",
  "/app/users": "Users",
  "/app/audit": "Audit log",
  "/app/tenants": "Tenants",
  "/app/monitoring": "System health",
  "/app/platform": "Platform overview",
  "/app/platform/tenants": "Tenant management",
  "/app/platform/commands": "Police commands",
  "/app/platform/roles": "Roles and permissions",
  "/app/platform/contracts": "Contracts",
  "/app/platform/configuration": "Platform configuration",
  "/app/platform/notifications": "Notification monitoring",
  "/app/platform/health": "System health",
  "/app/platform/support": "Support",
  "/app/security": "Password",
};

export function OpsLayout() {
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const live = useOpsRealtime();
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
  });
  const policeOffice = Boolean(user && POLICE_OFFICE_ROLES.has(user.role));
  const portal = policeOffice ? "Police Office" : "Command Control Center";
  const items = (policeOffice ? SHARED_NAV : COMMAND_NAV).filter((item) => can(user, item.permission));
  const navItems = [...items, { to: "/app/security", label: "Settings", icon: Settings, permission: "incidents:read" }];
  const root = { to: "/app", label: portal };
  const pageTitle = location.pathname === "/app" ? portal : TITLES[location.pathname] ?? portal;

  useEffect(() => {
    setMenuOpen(false);
    setNavOpen(false);
  }, [location.pathname]);

  async function signOut() {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    clear();
    window.location.assign("/login");
  }

  return (
    <div className="flex h-screen bg-canvas">
      {navOpen ? <button type="button" className="fixed inset-0 z-20 bg-navy-900/40 md:hidden" aria-label="Close navigation" onClick={() => setNavOpen(false)} /> : null}
      <aside className={`${navOpen ? "fixed inset-y-0 left-0 z-30 flex" : "hidden"} w-[240px] shrink-0 flex-col bg-navy-900 text-white md:flex`}>
        <div className="border-b border-white/15 px-3 py-3">
          <BrandMark href={root.to} stacked label={config.data?.data.appName ?? BRAND.name} />
          <p className="mt-2 text-xs text-slate-300">{portal}</p>
          <p className="mt-2 text-[11px] leading-4 text-slate-300">{brandingDisclaimer()}</p>
        </div>
        <nav className="flex flex-1 flex-col overflow-y-auto py-2">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/app"}
              className={({ isActive }) =>
                `mx-2 flex h-9 items-center gap-2 border-l-2 px-2 text-sm ${isActive ? "border-gold bg-navy-700 text-white" : "border-transparent text-slate-200 hover:bg-navy-800"}`
              }
            >
              <item.icon size={16} strokeWidth={1.75} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/15 px-3 py-3">
          <p className="truncate text-sm">{user?.fullName}</p>
          <p className="truncate text-xs text-slate-300">{user?.tenantName ?? (user ? ROLE_LABELS[user.role] : "")}</p>
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line bg-white px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" className="h-9 border border-line px-2 text-sm md:hidden" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
              Menu
            </button>
            <div className="min-w-0">
              <p className="truncate text-xs text-muted">
                <Link to={root.to} className="hover:text-ink">{root.label}</Link>
                <span> / </span>
                <span className="text-ink">{pageTitle}</span>
              </p>
              <h1 className="truncate text-sm font-semibold text-ink">{pageTitle}</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <span className={`h-2 w-2 rounded-full ${live ? "bg-ok" : "bg-warn"}`} />
              {live ? "Online" : "Reconnecting"}
            </span>
            <NotificationMenu />
            <div className="relative">
              <button type="button" className="text-right" aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen((open) => !open)}>
                <p className="text-sm leading-4 text-ink">{user?.fullName}</p>
                <p className="text-xs text-muted">{user ? ROLE_LABELS[user.role] : ""}</p>
              </button>
              {menuOpen ? (
                <div className="absolute right-0 z-20 mt-1 w-44 border border-line bg-white py-1 shadow-sm">
                  <Link className="block px-3 py-2 text-sm text-ink hover:bg-canvas" to="/app/security" onClick={() => setMenuOpen(false)}>
                    Password
                  </Link>
                  <button type="button" className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-canvas" onClick={() => void signOut()}>
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <Notice config={config.data?.data} />
        <main className="min-h-0 min-w-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function useOpsRealtime() {
  const token = useAuthStore((state) => state.accessToken);
  const queryClient = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!token) return;
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token }));
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { type?: string; data?: { id?: string } };
      if (message.type === "ready") setLive(true);
      if (message.type === "incident.created" || message.type === "incident.updated") {
        if (message.type === "incident.created" && message.data?.id) {
          useDeskStore.getState().markFresh(message.data.id);
          if (useDeskStore.getState().sound) playDeskTone();
        }
        void queryClient.invalidateQueries({ queryKey: ["incidents"] });
        void queryClient.invalidateQueries({ queryKey: ["incident"] });
        void queryClient.invalidateQueries({ queryKey: ["units"] });
        void queryClient.invalidateQueries({ queryKey: ["dispatch-summary"] });
      }
      if (message.type === "unit.location" || message.type === "unit.updated") {
        void queryClient.invalidateQueries({ queryKey: ["units"] });
      }
      if (message.type === "notification.created") {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      }
    };
    socket.onclose = () => setLive(false);
    return () => socket.close();
  }, [token, queryClient]);

  return live;
}

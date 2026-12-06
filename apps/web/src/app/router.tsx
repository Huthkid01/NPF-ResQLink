import { createBrowserRouter, Navigate } from "react-router-dom";
import { OpsLayout } from "../components/layout/OpsLayout";
import { AccountPage, AuditPage, StationsPage, UnitsPage, UsersPage } from "../features/admin/AdminPages";
import { AnalyticsPage, PlatformCommandsPage, PlatformConfigPage, PlatformContractsPage, PlatformHealthPage, PlatformNotificationsPage, PlatformRolesPage, PlatformSupportPage, PlatformTenantsPage } from "../features/platform/PlatformPages";
import { LoginPage, RegisterPage } from "../features/auth/AuthPages";
import { SecurityPage } from "../features/auth/SecurityPage";
import { HomeRedirect, RequireAuth, RequireSession } from "../features/auth/RequireAuth";
import { can, useAuthStore } from "../lib/auth-store";
import type { ReactNode } from "react";
import { HomePage } from "../features/citizen/HomePage";
import { AboutPage, ContactPage, FaqsPage, NearestStationPage, SafetyPage, ServicesPage, TrackLookupPage } from "../features/citizen/PublicPages";
import { ReportPage } from "../features/citizen/ReportPage";
import { TrackPage } from "../features/citizen/TrackPage";
import { CommandDesk } from "../features/incidents/CommandDesk";
import { IncidentBoard } from "../features/incidents/IncidentBoard";

function PlatformOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((state) => state.user);
  if (user?.role !== "platform_admin") return <Navigate to="/app" replace />;
  return children;
}

function DeskHome() {
  const user = useAuthStore((state) => state.user);
  if (!can(user, "incidents:read")) return <HomeRedirect />;
  const policeOffice = user?.role === "officer" || user?.role === "dispatcher";
  return <CommandDesk office={policeOffice ? "police" : "command"} />;
}

export const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
  { path: "/about", element: <AboutPage /> },
  { path: "/services", element: <ServicesPage /> },
  { path: "/faqs", element: <FaqsPage /> },
  { path: "/contact", element: <ContactPage /> },
  { path: "/safety", element: <SafetyPage /> },
  { path: "/nearest", element: <NearestStationPage /> },
  { path: "/report", element: <ReportPage /> },
  { path: "/track", element: <TrackLookupPage /> },
  { path: "/track/:token", element: <TrackPage /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/account", element: <RequireSession><AccountPage /></RequireSession> },
  {
    path: "/app",
    element: <RequireAuth><OpsLayout /></RequireAuth>,
    children: [
      { index: true, element: <DeskHome /> },
      { path: "incidents", element: <IncidentBoard layout="table" /> },
      { path: "map", element: <IncidentBoard layout="map" /> },
      { path: "units", element: <UnitsPage /> },
      { path: "stations", element: <StationsPage /> },
      { path: "users", element: <UsersPage /> },
      { path: "analytics", element: <AnalyticsPage /> },
      { path: "audit", element: <AuditPage /> },
      { path: "tenants", element: <PlatformOnly><PlatformTenantsPage /></PlatformOnly> },
      { path: "monitoring", element: <PlatformOnly><PlatformHealthPage /></PlatformOnly> },
      { path: "platform", element: <Navigate to="/app" replace /> },
      { path: "platform/tenants", element: <PlatformOnly><PlatformTenantsPage /></PlatformOnly> },
      { path: "platform/commands", element: <PlatformOnly><PlatformCommandsPage /></PlatformOnly> },
      { path: "platform/roles", element: <PlatformOnly><PlatformRolesPage /></PlatformOnly> },
      { path: "platform/contracts", element: <PlatformOnly><PlatformContractsPage /></PlatformOnly> },
      { path: "platform/configuration", element: <PlatformOnly><PlatformConfigPage /></PlatformOnly> },
      { path: "platform/notifications", element: <PlatformOnly><PlatformNotificationsPage /></PlatformOnly> },
      { path: "platform/health", element: <PlatformOnly><PlatformHealthPage /></PlatformOnly> },
      { path: "platform/support", element: <PlatformOnly><PlatformSupportPage /></PlatformOnly> },
      { path: "security", element: <SecurityPage /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

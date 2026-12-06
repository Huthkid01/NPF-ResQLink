import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { can, useAuthStore } from "../../lib/auth-store";

export function RequireAuth({ children }: { children: ReactNode }) {
  const ready = useAuthStore((state) => state.ready);
  const user = useAuthStore((state) => state.user);
  if (!ready) return <p className="p-6 text-sm text-muted">Checking session…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === "citizen") return <Navigate to="/" replace />;
  return children;
}

export function RequireSession({ children }: { children: ReactNode }) {
  const ready = useAuthStore((state) => state.ready);
  const user = useAuthStore((state) => state.user);
  if (!ready) return <p className="p-6 text-sm text-muted">Checking session…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export function HomeRedirect() {
  const user = useAuthStore((state) => state.user);
  if (can(user, "incidents:read")) return <Navigate to="/app" replace />;
  if (can(user, "tenants:read")) return <Navigate to="/app/platform/tenants" replace />;
  if (can(user, "system:read")) return <Navigate to="/app/platform/health" replace />;
  return <Navigate to="/" replace />;
}

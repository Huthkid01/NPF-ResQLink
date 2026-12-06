import type { ReactNode } from "react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, NavLink } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";
import type { PublicConfig } from "../../lib/types";
import { BrandFooter, BrandMark } from "../../components/BrandMark";
import { Notice } from "../../components/ui";
import { BRAND } from "../../branding";

const HOME_LINKS = [
  { to: "/", label: "Home", end: true },
  { to: "/about", label: "About", end: false },
  { to: "/services", label: "Services", end: false },
  { to: "/faqs", label: "FAQs", end: false },
  { to: "/contact", label: "Contact", end: false },
];

const REPORT_LINKS = [
  { to: "/", label: "Home", end: true },
  { to: "/track", label: "Track Report", end: false },
  { to: "/safety", label: "Safety Tips", end: false },
  { to: "/contact", label: "Contact", end: false },
];

export function CitizenShell({ children, nav = "home" }: { children: ReactNode; nav?: "home" | "report" }) {
  const user = useAuthStore((state) => state.user);
  const [open, setOpen] = useState(false);
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
  });
  const name = config.data?.data.appName ?? BRAND.name;
  const links = nav === "report" ? REPORT_LINKS : HOME_LINKS;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-line bg-white">
        <div className="flex h-14 w-full items-center justify-between gap-4 px-5 sm:px-8 lg:px-10">
          <BrandMark surface="light" href="/" label={name} subtitle="Nigeria Police Force" />
          <nav className="hidden items-center gap-5 text-sm text-ink md:flex">
            {links.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => isActive ? "font-semibold text-blue" : "hover:text-blue"}>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {user?.role === "citizen" ? <Link className="text-sm text-blue" to="/account">Account</Link> : null}
            {user && user.role !== "citizen" ? <Link className="text-sm text-blue" to="/app">Dashboard</Link> : null}
            {user ? null : <Link className="inline-flex h-9 items-center rounded-full bg-navy-900 px-4 text-sm font-medium text-white" to="/login">Login</Link>}
            <button type="button" className="h-9 border border-line px-2 text-sm md:hidden" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              Menu
            </button>
          </div>
        </div>
        {open ? (
          <nav className="border-t border-line px-4 py-2 md:hidden">
            {links.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className="block py-2 text-sm text-ink" onClick={() => setOpen(false)}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </header>
      <Notice config={config.data?.data} />
      <div className="flex flex-1 flex-col bg-canvas">{children}</div>
      <BrandFooter />
    </div>
  );
}

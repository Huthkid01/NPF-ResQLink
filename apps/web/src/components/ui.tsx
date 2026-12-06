import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { ApiError } from "../lib/api";
import type { PublicConfig } from "../lib/types";
import { INCIDENT_SEVERITY_LABELS, INCIDENT_STATUS_LABELS, type IncidentSeverity, type IncidentStatus } from "@resqlink/shared";
import { SEVERITY_DOT, STATUS_DOT } from "../lib/format";

function controlHeight(className: string | undefined, fallback: string) {
  return /(?:^|\s)h-/.test(className ?? "") ? "" : fallback;
}

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const styles = {
    primary: "border border-blue bg-blue text-white hover:bg-blue-hover",
    secondary: "border border-line bg-white text-ink hover:bg-canvas",
    danger: "border border-danger bg-danger text-white hover:bg-danger-hover",
    ghost: "border border-transparent text-ink hover:bg-canvas",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex ${controlHeight(className, "h-9")} items-center justify-center px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
    />
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-danger">{error}</span> : null}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`${controlHeight(props.className, "h-9")} w-full border border-line bg-white px-2 text-sm text-ink outline-none focus:border-blue ${props.className ?? ""}`}
    />
  );
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full border border-line bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-blue ${props.className ?? ""}`}
    />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`${controlHeight(props.className, "h-9")} w-full border border-line bg-white px-2 text-sm text-ink outline-none focus:border-blue ${props.className ?? ""}`}
    />
  );
}

export function Pagination({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-line bg-white px-3 py-2 text-xs text-muted">
      <span>Page {page} of {pages}</span>
      <span className="flex gap-2">
        <Button type="button" className="h-8" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button type="button" className="h-8" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </span>
    </div>
  );
}

export function StatusMark({ status }: { status: IncidentStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
      <span className={`h-1.5 w-1.5 ${STATUS_DOT[status]}`} />
      {INCIDENT_STATUS_LABELS[status]}
    </span>
  );
}

export function SeverityMark({ severity }: { severity: IncidentSeverity }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
      <span className={`h-1.5 w-1.5 ${SEVERITY_DOT[severity]}`} />
      {INCIDENT_SEVERITY_LABELS[severity]}
    </span>
  );
}

export function Notice({ config }: { config?: PublicConfig }) {
  if (!config) return null;
  if (config.simulationMode) {
    return (
      <div className="border-b border-warn bg-warn-soft px-4 py-2 text-sm text-ink">
        <strong className="font-semibold">Simulation only.</strong> Demo stations and response units. This system does not contact the Nigeria Police Force or any live command-and-control system.
      </div>
    );
  }
  return (
    <div className="border-b border-danger bg-danger-soft px-4 py-2 text-sm text-ink">
      <strong className="font-semibold">Not operational for live dispatch.</strong> No authorized police command connection is configured.
    </div>
  );
}

export function LoadingLine({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-sm text-muted">{children}</p>;
}

export function UnauthorizedLine() {
  return (
    <div className="px-3 py-6 text-sm">
      <p className="font-medium text-ink">You do not have access to this page.</p>
      <p className="mt-1 text-muted">Your account is signed in, and this action is outside your role or command.</p>
    </div>
  );
}

export function ErrorLine({ children, onRetry, error }: { children: ReactNode; onRetry?: () => void; error?: unknown }) {
  if (error instanceof ApiError && error.status === 403) return <UnauthorizedLine />;
  return (
    <div className="px-3 py-4 text-sm text-danger">
      <p>{children}</p>
      {onRetry ? (
        <button type="button" className="mt-2 text-blue underline" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-sm text-muted">{children}</p>;
}

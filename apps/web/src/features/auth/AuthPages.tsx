import type { ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { forgotPasswordSchema, loginSchema, registerSchema } from "@resqlink/shared";
import type { z } from "zod";
import { ApiError, api } from "../../lib/api";
import type { SessionUser } from "../../lib/auth-store";
import { useAuthStore } from "../../lib/auth-store";
import { BrandMark } from "../../components/BrandMark";
import { BRAND, brandingDisclaimer } from "../../branding";
import { Button, Field, TextInput } from "../../components/ui";
import type { PublicConfig } from "../../lib/types";

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetNote, setResetNote] = useState<string | null>(null);
  const [showReset, setShowReset] = useState(false);
  const form = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const resetForm = useForm<z.infer<typeof forgotPasswordSchema>>({ resolver: zodResolver(forgotPasswordSchema) });
  const submit = useMutation({
    mutationFn: (values: z.infer<typeof loginSchema>) =>
      api<{ data: { accessToken: string; user: SessionUser } }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      }),
    onSuccess: (result) => {
      setSession(result.data.accessToken, result.data.user);
      navigate(result.data.user.role === "citizen" ? "/" : "/app");
    },
    onError: (error) => setFormError(error instanceof ApiError ? error.message : "Sign in failed."),
  });

  return (
    <AuthShell title={showReset ? "Reset password" : "Staff and citizen sign in"}>
      {showReset ? (
        <form
          className="space-y-3"
          onSubmit={resetForm.handleSubmit((values) => {
            setResetNote(null);
            void api<{ data: { delivery: string; resetToken?: string } }>("/api/v1/auth/forgot-password", {
              method: "POST",
              body: JSON.stringify(values),
            })
              .then((result) => {
                setResetNote(
                  result.data.resetToken
                    ? `Email is not configured. Development reset token: ${result.data.resetToken}`
                    : "If that account exists, a reset was recorded. Email delivery is not configured.",
                );
              })
              .catch((error: unknown) => setResetNote(error instanceof ApiError ? error.message : "Reset request failed."));
          })}
        >
          <p className="text-sm leading-6 text-muted">Enter the email on the account. This records a reset. It does not send an email.</p>
          <Field label="Account email" error={resetForm.formState.errors.email?.message}>
            <TextInput type="email" autoComplete="username" {...resetForm.register("email")} />
          </Field>
          {resetNote ? <p className="text-sm text-ink">{resetNote}</p> : null}
          <Button type="submit" variant="primary" className="w-full">Request reset</Button>
          <button type="button" className="text-sm text-blue" onClick={() => setShowReset(false)}>
            Back to sign in
          </button>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={form.handleSubmit((values) => submit.mutate(values))}>
          <Field label="Email" error={form.formState.errors.email?.message}>
            <TextInput type="email" autoComplete="username" {...form.register("email")} />
          </Field>
          <Field label="Password" error={form.formState.errors.password?.message}>
            <TextInput type="password" autoComplete="current-password" {...form.register("password")} />
          </Field>
          <div className="flex justify-end">
            <button type="button" className="text-sm text-blue" onClick={() => setShowReset(true)}>
              Forgot password?
            </button>
          </div>
          {formError ? <p className="text-sm text-danger">{formError}</p> : null}
          <Button type="submit" variant="primary" className="w-full" disabled={submit.isPending}>
            {submit.isPending ? "Signing in…" : "Sign in"}
          </Button>
          <p className="text-sm text-muted">
            <Link className="text-blue" to="/register">Create a citizen account</Link>
            <span> · </span>
            <Link className="text-blue" to="/">Emergency alert</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema) });
  const submit = useMutation({
    mutationFn: (values: z.infer<typeof registerSchema>) =>
      api<{ data: { accessToken: string; user: SessionUser } }>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify(values),
      }),
    onSuccess: (result) => {
      setSession(result.data.accessToken, result.data.user);
      navigate("/");
    },
    onError: (error) => setFormError(error instanceof ApiError ? error.message : "Registration failed."),
  });

  return (
    <AuthShell title="Create a citizen account">
      <form className="space-y-3" onSubmit={form.handleSubmit((values) => submit.mutate(values))}>
        <Field label="Full name" error={form.formState.errors.fullName?.message}>
          <TextInput autoComplete="name" {...form.register("fullName")} />
        </Field>
        <Field label="Email" error={form.formState.errors.email?.message}>
          <TextInput type="email" autoComplete="email" {...form.register("email")} />
        </Field>
        <Field label="Phone" error={form.formState.errors.phone?.message}>
          <TextInput inputMode="tel" {...form.register("phone")} />
        </Field>
        <Field label="Password" error={form.formState.errors.password?.message}>
          <TextInput type="password" autoComplete="new-password" {...form.register("password")} />
        </Field>
        {formError ? <p className="text-sm text-danger">{formError}</p> : null}
        <Button type="submit" variant="primary" className="w-full" disabled={submit.isPending}>
          {submit.isPending ? "Creating account…" : "Create account"}
        </Button>
        <p className="text-sm">
          <Link className="text-blue" to="/login">Sign in instead</Link>
        </p>
      </form>
    </AuthShell>
  );
}

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
  });
  return (
    <div className="grid min-h-screen md:grid-cols-[280px_1fr]">
      <aside className="bg-navy-900 px-6 py-8 text-white">
        <BrandMark stacked label={config.data?.data.appName ?? BRAND.name} />
        <p className="mt-6 text-sm leading-6 text-slate-200">{BRAND.description}</p>
        <p className="mt-3 text-sm leading-6 text-slate-300">{brandingDisclaimer()}</p>
      </aside>
      <main className="flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-sm border border-line bg-white p-5">
          <h1 className="mb-4 text-base font-semibold">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}

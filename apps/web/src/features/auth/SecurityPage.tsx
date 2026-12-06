import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { changePasswordSchema, resetPasswordSchema } from "@resqlink/shared";
import type { z } from "zod";
import { Button, Field, TextInput } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";

export function SecurityPage() {
  const clear = useAuthStore((state) => state.clear);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changeForm = useForm<z.infer<typeof changePasswordSchema>>({ resolver: zodResolver(changePasswordSchema) });
  const resetForm = useForm<z.infer<typeof resetPasswordSchema>>({ resolver: zodResolver(resetPasswordSchema) });

  const change = useMutation({
    mutationFn: (values: z.infer<typeof changePasswordSchema>) =>
      api("/api/v1/auth/password", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: async () => {
      await api("/api/v1/auth/sessions/revoke-all", { method: "POST" });
      clear();
      window.location.assign("/login");
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Password change failed."),
  });

  const reset = useMutation({
    mutationFn: (values: z.infer<typeof resetPasswordSchema>) =>
      api("/api/v1/auth/reset-password", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: () => {
      setMessage("Password reset. Sign in with the new password. Previous sessions were revoked.");
      setError(null);
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Reset failed."),
  });

  return (
    <div className="mx-auto max-w-lg space-y-4 p-4">
      <form className="space-y-3 border border-line bg-white p-4" onSubmit={changeForm.handleSubmit((values) => change.mutate(values))}>
        <h2 className="text-sm font-semibold">Change password</h2>
        <Field label="Current password" error={changeForm.formState.errors.currentPassword?.message}>
          <TextInput type="password" autoComplete="current-password" {...changeForm.register("currentPassword")} />
        </Field>
        <Field label="New password" error={changeForm.formState.errors.newPassword?.message}>
          <TextInput type="password" autoComplete="new-password" {...changeForm.register("newPassword")} />
        </Field>
        <Button type="submit" variant="primary" disabled={change.isPending}>Update password</Button>
      </form>
      <form className="space-y-3 border border-line bg-white p-4" onSubmit={resetForm.handleSubmit((values) => reset.mutate(values))}>
        <h2 className="text-sm font-semibold">Use a reset token</h2>
        <p className="text-sm text-muted">Email delivery is not configured. In development the forgot-password response includes the token.</p>
        <Field label="Reset token" error={resetForm.formState.errors.token?.message}>
          <TextInput {...resetForm.register("token")} />
        </Field>
        <Field label="New password" error={resetForm.formState.errors.newPassword?.message}>
          <TextInput type="password" autoComplete="new-password" {...resetForm.register("newPassword")} />
        </Field>
        <Button type="submit" disabled={reset.isPending}>Reset password</Button>
      </form>
      {message ? <p className="text-sm text-ok">{message}</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export function UpdatePasswordForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMismatch(false);
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    if (password !== data.get("confirmation")) {
      setMismatch(true);
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const { data: user, error: sessionError } =
        await createClient().auth.getUser();
      if (sessionError || !user.user)
        throw new Error(
          "This reset link has expired. Request another password reset email.",
        );
      const { error: updateError } = await createClient().auth.updateUser({
        password,
      });
      if (updateError) throw updateError;
      router.push("/account");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Password could not be updated.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="auth-panel">
      <div className="section-kicker">
        <span /> Detective access
      </div>
      <h1>Choose a new password.</h1>
      <p className="auth-description">
        Your recovery link must be opened before updating your password.
      </p>
      <form
        className="auth-form"
        onSubmit={submit}
        aria-busy={pending}
        aria-describedby={error ? "update-password-error" : undefined}
      >
        <div className="field">
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            name="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            aria-describedby={mismatch ? "update-password-error" : undefined}
            minLength={8}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="new-password-confirmation">Confirm password</label>
          <input
            id="new-password-confirmation"
            name="confirmation"
            type="password"
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            aria-describedby={mismatch ? "update-password-error" : undefined}
            minLength={8}
            required
          />
        </div>
        {error && (
          <p id="update-password-error" className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button button-primary auth-submit"
          type="submit"
          disabled={!isSupabaseConfigured() || pending}
        >
          {pending ? "Updating…" : "Update password"}
        </button>
      </form>
      <span className="sr-only" role="status">
        {pending ? "Updating password." : ""}
      </span>
    </div>
  );
}

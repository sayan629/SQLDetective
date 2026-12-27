"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { recoveryRedirectUrl } from "@/lib/supabase/recovery-url";

type Mode = "sign-in" | "sign-up" | "reset";

const copy = {
  "sign-in": {
    title: "Welcome back, detective.",
    description: "Sign in to return to your investigations.",
    action: "Sign in",
  },
  "sign-up": {
    title: "Join the investigation.",
    description: "Create your detective account to get ready for future cases.",
    action: "Create account",
  },
  reset: {
    title: "Reset your password.",
    description: "Enter your email address to request a reset link.",
    action: "Request reset link",
  },
} as const;

export function AuthForm({
  mode,
  initialError = "",
  initialMessage = "",
}: {
  mode: Mode;
  initialError?: string;
  initialMessage?: string;
}) {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState(initialMessage);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(initialError);
  const [errorField, setErrorField] = useState<"confirmation" | null>(null);
  const [pending, setPending] = useState(false);
  const details = copy[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setErrorField(null);
    if (!configured) {
      setError("Supabase is not configured for this deployment.");
      return;
    }
    if (mode === "sign-up" && password !== confirmation) {
      setErrorField("confirmation");
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setPending(true);
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    try {
      const supabase = createClient();
      if (mode === "sign-in") {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (authError) throw authError;
        router.push("/account");
        router.refresh();
      } else if (mode === "sign-up") {
        const fullName = String(data.get("name") ?? "").trim();
        const { data: signedUp, error: authError } = await supabase.auth.signUp(
          {
            email,
            password,
            options: {
              data: { full_name: fullName },
              emailRedirectTo: `${window.location.origin}/auth/callback?next=/account&flow=signup`,
            },
          },
        );
        if (authError) throw authError;
        if (signedUp.session) {
          router.push("/account");
          router.refresh();
        } else
          setMessage(
            "Check your email for the confirmation link, then sign in.",
          );
      } else {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(
          email,
          {
            redirectTo: recoveryRedirectUrl(window.location.origin),
          },
        );
        if (authError) throw authError;
        setMessage(
          "If the address has an account, a password reset link is on its way.",
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Authentication could not be completed. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  async function signInWithGoogle() {
    if (!configured) return;
    setPending(true);
    setError("");
    try {
      const { error: authError } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/account`,
        },
      });
      if (authError) throw authError;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Google sign-in could not start.",
      );
      setPending(false);
    }
  }

  return (
    <div className="auth-panel">
      <div className="section-kicker">
        <span /> Detective access
      </div>
      <h1>{details.title}</h1>
      <p className="auth-description">{details.description}</p>
      <div className="auth-notice" role="note">
        <LockKeyhole size={16} aria-hidden="true" />{" "}
        {configured
          ? "Your account and progress are protected by Supabase Auth."
          : "Account access needs Supabase configuration. See the setup guide."}
      </div>
      <form
        onSubmit={submit}
        className="auth-form"
        aria-busy={pending}
        aria-describedby={error ? "auth-form-error" : undefined}
      >
        {mode === "sign-up" && (
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input
              id="name"
              name="name"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              placeholder="Your name"
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="email">Email address</label>
          <div className="input-wrap">
            <Mail size={17} aria-hidden="true" />
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="detective@example.com"
            />
          </div>
        </div>
        {mode !== "reset" && (
          <div className="field">
            <div className="field-heading">
              <label htmlFor="password">Password</label>
              {mode === "sign-in" && (
                <Link href="/reset-password">Forgot password?</Link>
              )}
            </div>
            <div className="input-wrap">
              <LockKeyhole size={17} aria-hidden="true" />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={
                  mode === "sign-up" ? "new-password" : "current-password"
                }
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
        )}
        {mode === "sign-up" && (
          <div className="field">
            <label htmlFor="confirm-password">Confirm password</label>
            <div className="input-wrap">
              <LockKeyhole size={17} aria-hidden="true" />
              <input
                id="confirm-password"
                name="confirm-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                aria-invalid={errorField === "confirmation" || undefined}
                aria-describedby={
                  errorField === "confirmation" ? "auth-form-error" : undefined
                }
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="Repeat your password"
              />
            </div>
          </div>
        )}
        {error && (
          <p id="auth-form-error" className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-message" role="status">
            {message}
          </p>
        )}
        <button
          className="button button-primary auth-submit"
          type="submit"
          disabled={!configured || pending}
        >
          {pending ? "Please wait…" : details.action}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <span className="sr-only" role="status">
        {pending ? "Authentication request in progress." : ""}
      </span>
      {mode !== "reset" && (
        <button
          type="button"
          className="button button-outline auth-submit auth-google"
          disabled={!configured || pending}
          onClick={() => void signInWithGoogle()}
        >
          Continue with Google
        </button>
      )}
      <div className="auth-switch">
        {mode === "sign-in" ? (
          <>
            New to SQL Detective? <Link href="/sign-up">Create an account</Link>
          </>
        ) : (
          <>
            Already have an account? <Link href="/sign-in">Sign in</Link>
          </>
        )}
      </div>
    </div>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";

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

export function AuthForm({ mode }: { mode: Mode }) {
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const details = copy[mode];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (mode === "sign-up" && password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setMessage(
      "Account access is coming in a future phase. This form does not save or send your information.",
    );
  }

  return (
    <div className="auth-panel">
      <div className="section-kicker">
        <span /> Detective access
      </div>
      <h1>{details.title}</h1>
      <p className="auth-description">{details.description}</p>
      <div className="auth-notice" role="note">
        <LockKeyhole size={16} aria-hidden="true" /> Preview only. Accounts are
        not active yet.
      </div>
      <form onSubmit={submit} className="auth-form">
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
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="Repeat your password"
              />
            </div>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-message" role="status">
            {message}
          </p>
        )}
        <button className="button button-primary auth-submit" type="submit">
          {details.action}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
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

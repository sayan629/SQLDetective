"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { NavigationLink } from "@/components/layout/navigation-link";
import { createClient } from "@/lib/supabase/client";
import { useSessionIdentity } from "@/components/shared/game-session-provider";

export function AuthNav({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const { userId, mode, retrySession } = useSessionIdentity();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!userId)
    return (
      <>
        <NavigationLink href="/sign-in" label="Sign in" />
        {mode === "error" && (
          <button
            type="button"
            className="nav-signout"
            onClick={() => void retrySession()}
          >
            Retry session
          </button>
        )}
      </>
    );
  return (
    <>
      <NavigationLink href="/account" label="My desk" />
      <button
        type="button"
        className="nav-signout"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError("");
          try {
            const { error: signOutError } = await createClient().auth.signOut();
            if (signOutError) throw signOutError;
            onNavigate?.();
            router.push("/");
            router.refresh();
          } catch (signOutError) {
            setError(
              signOutError instanceof Error
                ? signOutError.message
                : "Sign out failed. Please retry.",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error && (
        <span role="alert" className="form-error">
          {error}
        </span>
      )}
    </>
  );
}

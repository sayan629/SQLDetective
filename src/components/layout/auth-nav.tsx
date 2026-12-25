"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { NavigationLink } from "@/components/layout/navigation-link";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export function AuthNav({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.user));
    });
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (active) setSignedIn(Boolean(session?.user));
      },
    );
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  if (!signedIn) return <NavigationLink href="/sign-in" label="Sign in" />;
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
          const { error: signOutError } = await createClient().auth.signOut();
          setPending(false);
          if (signOutError) {
            setError(signOutError.message);
            return;
          }
          setSignedIn(false);
          onNavigate?.();
          router.push("/");
          router.refresh();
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

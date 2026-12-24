"use client";

import { useEffect } from "react";
import { ActionLink } from "@/components/ui/action-link";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main id="main" className="container interior">
      <div className="section-kicker">
        <span /> Application error
      </div>
      <h1>Something went wrong</h1>
      <p>Try loading this page again.</p>
      <div className="hero-actions">
        <button type="button" className="button button-primary" onClick={reset}>
          Try again
        </button>
        <ActionLink href="/" variant="outline">
          Home
        </ActionLink>
      </div>
    </main>
  );
}

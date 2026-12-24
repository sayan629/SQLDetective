import type { Metadata } from "next";
import { ArrowLeft, BookOpen } from "lucide-react";
import { ActionLink } from "@/components/ui/action-link";

export const metadata: Metadata = { title: "Field briefing" };

export default function BriefingPage() {
  return (
    <main id="main" className="container interior">
      <div className="section-kicker">
        <span /> Field briefing
      </div>
      <h1>Before you investigate</h1>
      <div className="briefing-card">
        <span className="step-icon">
          <BookOpen size={22} aria-hidden="true" />
        </span>
        <h2>Welcome, detective.</h2>
        <p>
          SQL Detective is a mystery game built around evidence and queries.
          You’ll review a case, explore its records, and use the results to
          build your theory.
        </p>
        <p className="availability">
          The investigation workspace is in development. Cases are not available
          in Phase 1.
        </p>
      </div>
      <ActionLink href="/" variant="outline">
        <ArrowLeft size={17} aria-hidden="true" /> Back to home
      </ActionLink>
    </main>
  );
}

import type { Metadata } from "next";
import { Archive } from "lucide-react";
import { CaseLibrary } from "@/components/cases/case-library";
export const metadata: Metadata = {
  title: "Case files",
  description: "Browse fictional SQL Detective investigation files.",
};
export default function CasesPage() {
  return (
    <main id="main" className="container archive-page">
      <div className="section-kicker">
        <span /> Classified archive
      </div>
      <div className="archive-title">
        <div>
          <h1>Case files</h1>
          <p>
            Every file holds a story. Follow the records to find what happened.
          </p>
        </div>
        <span className="sample-label">
          <Archive size={14} aria-hidden="true" /> Fictional files · preview
          statuses
        </span>
      </div>
      <CaseLibrary />
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Database, LockKeyhole } from "lucide-react";
import { caseFiles, getCaseFile } from "@/data/cases";
import { hasInvestigationDataset } from "@/lib/sql/datasets";
import { SqlEnginePreview } from "@/components/investigation/sql-engine-preview";
export const metadata: Metadata = { title: "Investigation preview" };
export function generateStaticParams() {
  return caseFiles
    .filter((file) => file.status !== "locked")
    .map((file) => ({ caseId: file.id }));
}
export default async function InvestigationPreview({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const file = getCaseFile((await params).caseId);
  if (!file || file.status === "locked") notFound();
  return (
    <main id="main" className="container handoff-page">
      <div className="section-kicker">
        <span /> Investigation handoff
      </div>
      <div className="handoff-card">
        <span className="card-icon">
          <Database size={24} aria-hidden="true" />
        </span>
        <h1>{file.title}</h1>
        <p>
          The case briefing is ready. The SQL investigation workspace is planned
          for Phase 5 and is not active yet.
        </p>
        <div className="detail-preview-note">
          <LockKeyhole size={16} aria-hidden="true" /> Preview only. No query
          execution or progress is saved.
        </div>
        <Link className="button button-outline" href={`/cases/${file.id}`}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to case briefing
        </Link>
      </div>
      {hasInvestigationDataset(file.id) ? (
        <SqlEnginePreview caseId={file.id} />
      ) : (
        <div className="detail-preview-note">
          A SQL dataset for this case is coming in a later phase.
        </div>
      )}
    </main>
  );
}

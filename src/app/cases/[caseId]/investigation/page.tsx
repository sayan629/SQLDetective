import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Database, LockKeyhole } from "lucide-react";
import { caseFiles, getCaseFile } from "@/data/cases";
import { hasInvestigationDataset } from "@/lib/sql/datasets";
import { InvestigationWorkspace } from "@/components/investigation/investigation-workspace";

export const metadata: Metadata = { title: "Investigation workspace" };
export function generateStaticParams() {
  return caseFiles
    .filter((file) => file.status !== "locked")
    .map((file) => ({ caseId: file.id }));
}
export default async function InvestigationPage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const file = getCaseFile((await params).caseId);
  if (!file || file.status === "locked") notFound();
  if (hasInvestigationDataset(file.id))
    return <InvestigationWorkspace key={file.id} caseFile={file} />;
  return (
    <main id="main" className="container handoff-page">
      <div className="section-kicker">
        <span /> Investigation workspace
      </div>
      <div className="handoff-card">
        <span className="card-icon">
          <Database size={24} aria-hidden="true" />
        </span>
        <h1>{file.title}</h1>
        <p>
          The SQL dataset for this case is not ready yet. The case briefing
          remains available.
        </p>
        <div className="detail-preview-note">
          <LockKeyhole size={16} aria-hidden="true" /> No queries or progress
          are saved for this case.
        </div>
        <Link className="button button-outline" href={`/cases/${file.id}`}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to case briefing
        </Link>
      </div>
    </main>
  );
}

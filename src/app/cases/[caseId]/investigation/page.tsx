import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Database, LockKeyhole } from "lucide-react";
import { caseFiles, getCaseFile } from "@/data/cases";
import { hasInvestigationDataset } from "@/lib/sql/datasets";
import { InvestigationWorkspace } from "@/components/investigation/investigation-workspace";
import {
  managedCaseDocument,
  publishedCaseVersionForSlug,
} from "@/lib/supabase/managed-cases";
import { managedRuntime } from "@/lib/managed-runtime";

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
  const id = (await params).caseId;
  const document = await managedCaseDocument(id);
  if (document)
    return (
      <InvestigationWorkspace
        key={id}
        caseFile={managedRuntime(id, document).caseFile}
        document={document}
      />
    );
  const file = getCaseFile(id);
  if (!file) {
    const version = await publishedCaseVersionForSlug(id);
    if (version) redirect("/cases/" + version + "/investigation");
  }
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

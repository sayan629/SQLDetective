import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock3,
  Database,
  LockKeyhole,
  MapPin,
  Target,
  UserRound,
} from "lucide-react";
import { caseFiles, getCaseFile } from "@/data/cases";
import {
  managedCaseDocument,
  publishedCaseVersionForSlug,
} from "@/lib/supabase/managed-cases";
import { managedRuntime } from "@/lib/managed-runtime";

async function resolveCase(id: string) {
  const existing = getCaseFile(id);
  if (existing) return existing;
  const document = await managedCaseDocument(id);
  return document ? managedRuntime(id, document).caseFile : undefined;
}

export function generateStaticParams() {
  return caseFiles.map((file) => ({ caseId: file.id }));
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ caseId: string }>;
}): Promise<Metadata> {
  const file = await resolveCase((await params).caseId);
  return {
    title: file?.title ?? "Case not found",
    description: file?.description,
  };
}
export default async function CaseDetailPage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const file = await resolveCase((await params).caseId);
  if (!file) {
    const version = await publishedCaseVersionForSlug((await params).caseId);
    if (version) redirect("/cases/" + version);
    notFound();
  }
  const locked = file.status === "locked";
  return (
    <main id="main" className="container case-detail">
      <Link className="back-link" href="/cases">
        <ArrowLeft size={16} aria-hidden="true" /> All case files
      </Link>
      <div className="detail-hero">
        {file.cover && (
          <Image
            src={file.cover}
            alt=""
            width={900}
            height={300}
            className="managed-cover"
          />
        )}
        <div className="section-kicker">
          <span /> Classified / {file.category}
        </div>
        <div className="detail-title-line">
          <h1>{file.title}</h1>
          <span className={`case-status status-${file.status}`}>
            {file.status === "in-progress"
              ? "In Progress"
              : file.status[0].toUpperCase() + file.status.slice(1)}
          </span>
        </div>
        <p>{file.description}</p>
        <div className="detail-metadata">
          <span>
            <Clock3 size={16} aria-hidden="true" /> {file.estimatedMinutes} min
          </span>
          <span>
            <Target size={16} aria-hidden="true" /> {file.difficulty}
          </span>
          <span>
            <Database size={16} aria-hidden="true" /> {file.evidence.length}{" "}
            evidence sets
          </span>
        </div>
      </div>
      <div className="detail-preview-note">
        <LockKeyhole size={16} aria-hidden="true" /> Fictional case and sample
        status. Investigation progress is not saved.
      </div>
      <div className="detail-grid">
        <div className="detail-primary">
          <section className="detail-panel" aria-labelledby="incident-title">
            <div className="detail-panel-heading">
              <span className="card-icon">
                <MapPin size={20} aria-hidden="true" />
              </span>
              <div>
                <span className="micro-label">Case briefing</span>
                <h2 id="incident-title">The incident</h2>
              </div>
            </div>
            <p>{file.incident.summary}</p>
            <div className="incident-facts">
              <span>
                <MapPin size={16} aria-hidden="true" /> {file.incident.location}
              </span>
              <span>
                <CalendarDays size={16} aria-hidden="true" />{" "}
                {file.incident.date}
              </span>
            </div>
          </section>
          <section className="detail-panel" aria-labelledby="objectives-title">
            <div className="detail-panel-heading">
              <span className="card-icon">
                <Target size={20} aria-hidden="true" />
              </span>
              <div>
                <span className="micro-label">Field checklist</span>
                <h2 id="objectives-title">Investigation objectives</h2>
              </div>
            </div>
            <ol className="objective-list">
              {file.objectives.map((objective, index) => (
                <li key={objective}>
                  <span>0{index + 1}</span>
                  {objective}
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="detail-secondary">
          <section className="detail-panel" aria-labelledby="victim-title">
            <div className="detail-panel-heading">
              <span className="card-icon">
                <UserRound size={20} aria-hidden="true" />
              </span>
              <div>
                <span className="micro-label">Victim profile</span>
                <h2 id="victim-title">{file.victim.name}</h2>
              </div>
            </div>
            <dl className="detail-facts">
              <div>
                <dt>Occupation</dt>
                <dd>{file.victim.occupation}</dd>
              </div>
              <div>
                <dt>Cause of death</dt>
                <dd>{file.victim.cause}</dd>
              </div>
            </dl>
          </section>
          <section className="detail-panel" aria-labelledby="evidence-title">
            <div className="detail-panel-heading">
              <span className="card-icon">
                <Database size={20} aria-hidden="true" />
              </span>
              <div>
                <span className="micro-label">Available records</span>
                <h2 id="evidence-title">Evidence overview</h2>
              </div>
            </div>
            <ul className="evidence-list">
              {file.evidence.map((item) => (
                <li key={item.name}>
                  <strong>{item.name}</strong>
                  <span>{item.records} records</span>
                  <p>{item.description}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <div className="case-start">
        <div>
          <span className="micro-label">Next step</span>
          <h2>
            {locked
              ? "File access restricted"
              : "Ready to follow the evidence?"}
          </h2>
          <p>
            {locked
              ? "This file is locked in the preview."
              : "Open the investigation handoff. The SQL workspace arrives in Phase 5."}
          </p>
        </div>
        {locked ? (
          <span className="button button-outline" aria-disabled="true">
            <LockKeyhole size={16} aria-hidden="true" /> Locked
          </span>
        ) : (
          <Link
            href={`/cases/${file.id}/investigation`}
            className="button button-primary"
          >
            {file.status === "in-progress"
              ? "Continue Investigation"
              : "Start Investigation"}{" "}
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        )}
      </div>
    </main>
  );
}

import Link from "next/link";
import { ArrowUpRight, Clock3, Database } from "lucide-react";
import type { CasePreview } from "@/data/dashboard";

export function DifficultyBadge({
  difficulty,
}: {
  difficulty: CasePreview["difficulty"];
}) {
  return (
    <span className={`difficulty difficulty-${difficulty.toLowerCase()}`}>
      {difficulty}
    </span>
  );
}
export function CaseCard({ caseFile }: { caseFile: CasePreview }) {
  return (
    <article className="dashboard-card case-card">
      <div className="case-card-top">
        <span className="case-index">
          FILE / {caseFile.id.toUpperCase().replaceAll("-", " ")}
        </span>
        <DifficultyBadge difficulty={caseFile.difficulty} />
      </div>
      <div className="case-art" aria-hidden="true">
        <span className="case-art-grid" />
        <span className="case-art-number">{caseFile.title.slice(0, 1)}</span>
        <span className="case-art-cross">+</span>
      </div>
      <h3>{caseFile.title}</h3>
      <p>{caseFile.setting}</p>
      <div className="case-meta">
        <span>
          <Database size={14} aria-hidden="true" /> {caseFile.evidence} records
        </span>
        <span>
          <Clock3 size={14} aria-hidden="true" /> {caseFile.duration}
        </span>
      </div>
      <div className="case-card-footer">
        <Link href={`/cases/${caseFile.id}`} className="case-detail-link">
          View case file <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

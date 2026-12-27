import type { CaseFile } from "@/data/cases";
import type { CaseDocument } from "@/lib/managed-case";

export type CaseCard = Pick<
  CaseFile,
  | "id"
  | "title"
  | "description"
  | "category"
  | "difficulty"
  | "status"
  | "estimatedMinutes"
> & { evidenceCount: number };
export interface PublishedCaseSummary {
  version_id: string;
  slug: string;
  title: string;
  description: string;
  difficulty: CaseFile["difficulty"];
  minutes: number;
  evidence_count: number;
}
export interface AdminCaseSummary {
  id: string;
  slug: string;
  status: "draft" | "published" | "archived";
  published_version: string | null;
  title: string;
  description: string;
  difficulty: CaseFile["difficulty"];
  created_at: string;
  updated_at: string;
}
export interface AdminCaseRecord extends AdminCaseSummary {
  document: CaseDocument;
}
export interface VersionSummary {
  id: string;
  version: number;
  created_at: string;
}
export interface AdminCatalogFilters {
  search: string;
  status: string;
  difficulty: string;
  sort: "updated" | "created";
  page: number;
}
export interface AdminCatalogPage {
  items: AdminCaseSummary[];
  total: number;
}

export function caseCard(file: CaseFile): CaseCard {
  const {
    id,
    title,
    description,
    category,
    difficulty,
    status,
    estimatedMinutes,
  } = file;
  return {
    id,
    title,
    description,
    category,
    difficulty,
    status,
    estimatedMinutes,
    evidenceCount: file.evidence.length,
  };
}
export function publishedCard(row: PublishedCaseSummary): CaseCard {
  return {
    id: "managed-" + row.version_id,
    title: row.title,
    description: row.description,
    category: "Cold case",
    difficulty: row.difficulty,
    status: "available",
    estimatedMinutes: row.minutes,
    evidenceCount: row.evidence_count,
  };
}

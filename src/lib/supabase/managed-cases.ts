import { createClient } from "./server";
import { isSupabaseConfigured } from "./config";
import { type PublicCaseDocument } from "@/lib/managed-case";
import { cache } from "react";
import type { CaseFile } from "@/data/cases";
import type { PublishedCaseSummary } from "@/lib/case-catalog";

export async function requireCaseAdmin() {
  if (!isSupabaseConfigured()) return null;
  const client = await createClient();
  const { data: claims, error } = await client.auth.getClaims();
  if (error || !claims?.claims?.sub) return null;
  const { data: admin } = await client.rpc("is_case_admin");
  return admin === true ? client : null;
}

export async function publishedManagedCases(): Promise<PublishedCaseSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const client = await createClient();
  const { data, error } = await client.rpc("published_case_catalog");
  if (error || !Array.isArray(data)) return [];
  return data as PublishedCaseSummary[];
}

export async function publishedCaseVersionForSlug(slug: string) {
  if (!/^[a-z][a-z0-9-]{2,63}$/.test(slug)) return null;
  if (!isSupabaseConfigured()) return null;
  const client = await createClient();
  const { data, error } = await client.rpc("published_case_catalog", {
    p_slug: slug,
  });
  const match =
    !error && Array.isArray(data)
      ? (data[0] as PublishedCaseSummary | undefined)
      : null;
  return match ? "managed-" + match.version_id : null;
}

const managedId =
  /^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Briefing = Pick<
  CaseFile,
  "title" | "description" | "difficulty" | "victim" | "objectives" | "evidence"
> & {
  briefing: string;
  minutes: number;
  cover: string;
  incident: { location: string; date: string };
};
export const managedCaseBriefing = cache(
  async (id: string): Promise<CaseFile | null> => {
    if (!isSupabaseConfigured() || !managedId.test(id)) return null;
    const client = await createClient();
    const { data, error } = await client.rpc("managed_case_briefing", {
      p_version: id.slice(8),
    });
    if (
      error ||
      !data ||
      !Array.isArray(data.objectives) ||
      !Array.isArray(data.evidence)
    )
      return null;
    const b = data as Briefing;
    return {
      id,
      title: b.title,
      description: b.description,
      difficulty: b.difficulty,
      category: "Cold case",
      status: "available",
      estimatedMinutes: b.minutes,
      cover: b.cover || undefined,
      victim: b.victim,
      incident: { ...b.incident, summary: b.briefing },
      objectives: b.objectives,
      evidence: b.evidence,
    };
  },
);

export async function managedCaseDocument(
  id: string,
): Promise<PublicCaseDocument | null> {
  if (!isSupabaseConfigured() || !managedId.test(id)) return null;
  const client = await createClient();
  const { data, error } = await client.rpc("managed_case_version", {
    p_version: id.slice(8),
  });
  if (
    error ||
    !data ||
    !Array.isArray(data.objectives) ||
    !Array.isArray(data.tables)
  )
    return null;
  return data as PublicCaseDocument;
}

import { createClient } from "./server";
import { isSupabaseConfigured } from "./config";
import { validateDocument, type CaseDocument } from "@/lib/managed-case";

export async function requireCaseAdmin() {
  if (!isSupabaseConfigured()) return null;
  const client = await createClient();
  const { data: claims, error } = await client.auth.getClaims();
  if (error || !claims?.claims?.sub) return null;
  const { data: admin } = await client.rpc("is_case_admin");
  return admin === true ? client : null;
}

export async function publishedManagedCases() {
  if (!isSupabaseConfigured()) return [];
  const client = await createClient();
  const { data, error } = await client.rpc("published_cases");
  if (error || !Array.isArray(data)) return [];
  return data as { version_id: string; slug: string; document: CaseDocument }[];
}

export async function publishedCaseVersionForSlug(slug: string) {
  if (!/^[a-z][a-z0-9-]{2,63}$/.test(slug)) return null;
  const cases = await publishedManagedCases();
  const match = cases.find((item) => item.slug === slug);
  return match ? "managed-" + match.version_id : null;
}

export async function managedCaseDocument(
  id: string,
): Promise<CaseDocument | null> {
  if (
    !isSupabaseConfigured() ||
    !/^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      id,
    )
  )
    return null;
  const client = await createClient();
  const { data, error } = await client.rpc("managed_case_version", {
    p_version: id.slice(8),
  });
  if (error || !data || validateDocument(data).length) return null;
  return data as CaseDocument;
}

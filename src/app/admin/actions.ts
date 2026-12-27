"use server";

import { revalidatePath } from "next/cache";
import { requireCaseAdmin } from "@/lib/supabase/managed-cases";
import { validateDocument, type CaseDocument } from "@/lib/managed-case";
import observatoryExample from "../../../docs/examples/observatory-case.json";
import type {
  AdminCaseRecord,
  AdminCatalogFilters,
  AdminCatalogPage,
  VersionSummary,
} from "@/lib/case-catalog";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function checkId(id: string) {
  if (typeof id !== "string" || !uuid.test(id))
    throw new Error("Invalid case ID.");
}
export async function loadAdminCaseSummaries(
  filters: AdminCatalogFilters,
): Promise<AdminCatalogPage> {
  const client = await requireCaseAdmin();
  if (!client) throw new Error("Administrator access required.");
  if (
    !filters ||
    typeof filters.search !== "string" ||
    filters.search.length > 200 ||
    !["all", "draft", "published", "archived"].includes(filters.status) ||
    !["all", "Beginner", "Intermediate", "Advanced", "Expert"].includes(
      filters.difficulty,
    ) ||
    !["updated", "created"].includes(filters.sort) ||
    !Number.isSafeInteger(filters.page) ||
    filters.page < 0 ||
    filters.page > 100000
  )
    throw new Error("Invalid catalog filters.");
  const { data, error } = await client.rpc("admin_case_catalog", {
    p_search: filters.search,
    p_status: filters.status,
    p_difficulty: filters.difficulty,
    p_sort: filters.sort,
    p_page: filters.page,
  });
  if (error || !data || !Array.isArray(data.items))
    throw new Error("Case list unavailable.");
  return data as AdminCatalogPage;
}

export async function loadAdminCase(id: string): Promise<AdminCaseRecord> {
  const client = await requireCaseAdmin();
  if (!client) throw new Error("Administrator access required.");
  checkId(id);
  const { data, error } = await client
    .from("managed_cases")
    .select("id,slug,status,published_version,document,created_at,updated_at")
    .eq("id", id)
    .single();
  if (error || !data) throw new Error("Case could not be loaded.");
  const document = data.document as CaseDocument;
  return {
    ...data,
    document,
    title: document.title,
    description: document.description,
    difficulty: document.difficulty,
  } as AdminCaseRecord;
}

export async function loadObservatoryExample() {
  if (!(await requireCaseAdmin()))
    throw new Error("Administrator access required.");
  return observatoryExample;
}

export async function loadAdminCaseVersions(
  caseId: string,
  page = 0,
): Promise<{ items: VersionSummary[]; total: number }> {
  const client = await requireCaseAdmin();
  if (!client) throw new Error("Administrator access required.");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      caseId,
    )
  )
    throw new Error("Invalid case ID.");
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000)
    throw new Error("Invalid page.");
  const { data, error, count } = await client
    .from("managed_case_versions")
    .select("id,version,created_at", { count: "exact" })
    .eq("case_id", caseId)
    .order("version", { ascending: false })
    .range(page * 20, page * 20 + 19);
  if (error) throw new Error("Version history could not be loaded.");
  return { items: (data ?? []) as VersionSummary[], total: count ?? 0 };
}

export async function loadAdminCaseVersion(
  caseId: string,
  versionId: string,
): Promise<CaseDocument> {
  const client = await requireCaseAdmin();
  if (!client) throw new Error("Administrator access required.");
  checkId(caseId);
  checkId(versionId);
  const { data, error } = await client
    .from("managed_case_versions")
    .select("document")
    .eq("case_id", caseId)
    .eq("id", versionId)
    .single();
  if (error || !data) throw new Error("Version could not be loaded.");
  return data.document as CaseDocument;
}

export async function manageCase(input: {
  action: string;
  id: string | null;
  slug: string;
  document: unknown;
}): Promise<{ ok: boolean; message: string; id?: string }> {
  const client = await requireCaseAdmin();
  if (!client) return { ok: false, message: "Administrator access required." };
  if (
    !["create", "edit", "publish", "unpublish", "archive", "restore"].includes(
      input.action,
    )
  )
    return { ok: false, message: "Unknown action." };
  if (input.action === "create" && !/^[a-z][a-z0-9-]{2,63}$/.test(input.slug))
    return {
      ok: false,
      message: "Use a lowercase slug of 3 to 64 letters, digits and hyphens.",
    };
  if (input.action === "publish") {
    const { data } = await client
      .from("managed_cases")
      .select("document")
      .eq("id", input.id)
      .single();
    try {
      const errors = validateDocument(data?.document);
      if (errors.length) return { ok: false, message: errors.join(" ") };
    } catch {
      return { ok: false, message: "Invalid case document." };
    }
  }
  const { data: id, error } = await client.rpc("manage_case", {
    p_action: input.action,
    p_id: input.id,
    p_slug: input.slug,
    p_document:
      input.action === "create" || input.action === "edit"
        ? input.document
        : null,
  });
  if (error)
    return {
      ok: false,
      message:
        error.code === "23505" ? "That slug already exists." : error.message,
    };
  revalidatePath("/admin", "layout");
  revalidatePath("/cases");
  return {
    ok: true,
    message: "Change saved.",
    id: typeof id === "string" ? id : undefined,
  };
}

"use server";

import { revalidatePath } from "next/cache";
import { requireCaseAdmin } from "@/lib/supabase/managed-cases";
import { validateDocument } from "@/lib/managed-case";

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

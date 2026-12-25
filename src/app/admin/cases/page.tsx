import { requireCaseAdmin } from "@/lib/supabase/managed-cases";
import { AdminCases } from "@/components/admin/case-editor";
import type { CaseDocument } from "@/lib/managed-case";
export const dynamic = "force-dynamic";
export default async function AdminCasesPage() {
  const client = await requireCaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from("managed_cases")
    .select("id,slug,status,document,created_at,updated_at")
    .order("updated_at", { ascending: false });
  if (error) return <p role="alert">Case list unavailable.</p>;
  return (
    <AdminCases
      cases={
        (data ?? []) as {
          id: string;
          slug: string;
          status: string;
          document: CaseDocument;
          created_at: string;
          updated_at: string;
        }[]
      }
    />
  );
}

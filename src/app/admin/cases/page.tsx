import { AdminCases } from "@/components/admin/case-editor";
import { loadAdminCaseSummaries } from "@/app/admin/actions";
import type { AdminCatalogPage } from "@/lib/case-catalog";
export const dynamic = "force-dynamic";
export default async function AdminCasesPage() {
  let initial: AdminCatalogPage;
  try {
    initial = await loadAdminCaseSummaries({
      search: "",
      status: "all",
      difficulty: "all",
      sort: "updated",
      page: 0,
    });
  } catch {
    return <p role="alert">Case list unavailable.</p>;
  }
  return <AdminCases initial={initial} />;
}

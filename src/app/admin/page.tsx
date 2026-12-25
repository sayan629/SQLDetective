import { AdminOverview } from "@/components/admin/admin-overview";
import { requireCaseAdmin } from "@/lib/supabase/managed-cases";
export const dynamic = "force-dynamic";
export default async function AdminPage() {
  const client = await requireCaseAdmin();
  if (!client) return null;
  const [detectives, audit] = await Promise.all([
    client.rpc("admin_dashboard_counts"),
    client
      .from("case_admin_audit")
      .select("action,created_at")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const stats: [string, number][] = detectives.error
    ? []
    : [
        ["Total managed cases", detectives.data?.cases ?? 0],
        ...["published", "draft", "archived"].map((s): [string, number] => [
          s,
          detectives.data?.[s] ?? 0,
        ]),
        ["Registered detectives", detectives.data?.detectives ?? 0],
        ["Completed investigations", detectives.data?.completed ?? 0],
      ];
  return (
    <AdminOverview
      stats={stats}
      statsUnavailable={!!detectives.error}
      activityUnavailable={!!audit.error}
      activity={audit.data ?? []}
    />
  );
}

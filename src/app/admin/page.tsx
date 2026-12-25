import Link from "next/link";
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
  if (detectives.error || audit.error)
    return <p role="alert">Dashboard data unavailable.</p>;
  const stats = [
    ["Total managed cases", detectives.data?.cases ?? 0],
    ...["published", "draft", "archived"].map((s) => [
      s,
      detectives.data?.[s] ?? 0,
    ]),
    ["Registered detectives", detectives.data?.detectives ?? 0],
    ["Completed investigations", detectives.data?.completed ?? 0],
  ];
  return (
    <>
      <div className="section-kicker">
        <span /> Admin workspace
      </div>
      <h1>Case administration</h1>
      <div className="admin-metrics">
        {stats.map(([label, value]) => (
          <article className="leaderboard-surface" key={label}>
            <span className="micro-label">{label}</span>
            <h2>{value}</h2>
          </article>
        ))}
      </div>
      <Link className="button button-primary" href="/admin/cases">
        Manage cases
      </Link>
      <section className="leaderboard-surface">
        <h2>Recent activity</h2>
        {audit.data?.length ? (
          <ul>
            {audit.data.map((r, i) => (
              <li key={i}>
                {r.action} · {new Date(r.created_at).toLocaleString()}
              </li>
            ))}
          </ul>
        ) : (
          <p>No administrative activity yet.</p>
        )}
      </section>
    </>
  );
}

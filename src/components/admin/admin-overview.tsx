import Link from "next/link";

export function AdminOverview({
  stats,
  statsUnavailable,
  activityUnavailable,
  activity,
}: {
  stats: [string, number][];
  statsUnavailable: boolean;
  activityUnavailable: boolean;
  activity: { action: string; created_at: string }[];
}) {
  return (
    <div className="admin-overview">
      <div className="section-kicker">
        <span /> Admin workspace
      </div>
      <h1>Case administration</h1>
      {statsUnavailable && (
        <p role="alert">Dashboard statistics unavailable.</p>
      )}
      <div className="admin-metrics" aria-label="Administration statistics">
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
      <section
        className="leaderboard-surface admin-audit"
        aria-labelledby="audit-title"
      >
        <h2 id="audit-title">Recent activity</h2>
        {activityUnavailable ? (
          <p role="alert">Administrative activity unavailable.</p>
        ) : activity.length ? (
          <ul>
            {activity.map((entry, i) => (
              <li key={i}>
                {entry.action} · {new Date(entry.created_at).toLocaleString()}
              </li>
            ))}
          </ul>
        ) : (
          <p>No administrative activity yet.</p>
        )}
      </section>
    </div>
  );
}

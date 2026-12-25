import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BadgeCheck, FolderOpen, ShieldCheck } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { levelForXp } from "@/lib/game/levels";

export const metadata: Metadata = { title: "My detective desk" };
export const dynamic = "force-dynamic";
interface Profile {
  display_name: string;
}
interface Progress {
  xp: number;
  level: number;
  rank: string;
  cases_completed: number;
}
interface CaseRow {
  case_id: string;
  status: string;
  score: number | null;
}
interface AchievementRow {
  achievement_id: string;
}
interface SessionRow {
  id: string;
  case_id: string;
  started_at: string;
  completed_at: string | null;
  score: number | null;
  sql_attempts: number;
}

export default async function AccountPage() {
  if (!isSupabaseConfigured()) redirect("/sign-in");
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/sign-in");
  const [
    profileResponse,
    progressResponse,
    casesResponse,
    achievementsResponse,
    sessionsResponse,
  ] = await Promise.all([
    supabase.from("profiles").select("display_name").single(),
    supabase
      .from("user_progress")
      .select("xp,level,rank,cases_completed")
      .single(),
    supabase
      .from("case_progress")
      .select("case_id,status,score")
      .order("started_at", { ascending: false }),
    supabase
      .from("user_achievements")
      .select("achievement_id")
      .order("unlocked_at", { ascending: false }),
    supabase
      .from("investigation_sessions")
      .select("id,case_id,started_at,completed_at,score,sql_attempts")
      .order("started_at", { ascending: false })
      .limit(20),
  ]);
  const error =
    profileResponse.error ??
    progressResponse.error ??
    casesResponse.error ??
    achievementsResponse.error ??
    sessionsResponse.error;
  if (error)
    return (
      <main id="main" className="container account-page">
        <div className="auth-panel" role="alert">
          <h1>Could not load your desk.</h1>
          <p>{error.message}</p>
          <Link href="/dashboard" className="button button-outline">
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  const profile = profileResponse.data as Profile;
  const progress = progressResponse.data as Progress;
  const cases = (casesResponse.data ?? []) as CaseRow[];
  const achievements = (achievementsResponse.data ?? []) as AchievementRow[];
  const sessions = (sessionsResponse.data ?? []) as SessionRow[];
  const level = levelForXp(progress.xp);
  const { data: isAdmin } = await supabase.rpc("is_case_admin");
  return (
    <main id="main" className="container account-page">
      <div className="section-kicker">
        <span /> Authenticated detective desk
      </div>
      <h1>{profile.display_name}</h1>
      {isAdmin === true && (
        <Link className="button button-outline" href="/admin">
          Admin workspace
        </Link>
      )}
      <p className="workspace-muted">
        Saved to your account. Your SQL queries still run only in the browser.
      </p>
      <div className="account-stats">
        <div>
          <ShieldCheck size={20} aria-hidden="true" />
          <strong>Level {progress.level}</strong>
          <span>{progress.rank}</span>
        </div>
        <div>
          <strong>{progress.xp}</strong>
          <span>Total XP · {level.xpToNextLevel} to next level</span>
        </div>
        <div>
          <strong>{progress.cases_completed}</strong>
          <span>Cases closed</span>
        </div>
        <div>
          <strong>{achievements.length}</strong>
          <span>Achievements</span>
        </div>
      </div>
      <div className="account-columns">
        <section className="dashboard-card">
          <h2>
            <FolderOpen size={18} aria-hidden="true" /> Investigation history
          </h2>
          {sessions.length ? (
            <ul>
              {sessions.map((item) => (
                <li key={item.id}>
                  <div>
                    <Link href={`/cases/${item.case_id}/investigation`}>
                      {item.case_id.replaceAll("-", " ")}
                    </Link>
                    <small>
                      {new Date(item.started_at).toLocaleDateString()} ·{" "}
                      {item.sql_attempts} SQL attempts
                    </small>
                  </div>
                  <span>
                    {item.completed_at
                      ? `${item.score ?? 0} / 1,000`
                      : "In progress"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              No investigations saved yet.{" "}
              <Link href="/cases">Browse case files</Link>.
            </p>
          )}
        </section>
        <section className="dashboard-card">
          <h2>
            <BadgeCheck size={18} aria-hidden="true" /> Unlocked achievements
          </h2>
          {achievements.length ? (
            <ul>
              {achievements.map((item) => (
                <li key={item.achievement_id}>
                  {item.achievement_id.replaceAll("-", " ")}
                </li>
              ))}
            </ul>
          ) : (
            <p>Complete objectives to earn your first achievement.</p>
          )}
        </section>
      </div>
      {cases.length > 0 && (
        <p className="workspace-muted">
          {cases.filter((item) => item.status === "completed").length} saved
          case files completed.
        </p>
      )}
    </main>
  );
}

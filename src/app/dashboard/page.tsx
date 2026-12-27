import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CircleCheck,
  Clock3,
  Fingerprint,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { dashboardData } from "@/data/dashboard";
import { DashboardSidebar } from "@/components/dashboard/dashboard-sidebar";
import { CaseCard, DifficultyBadge } from "@/components/dashboard/case-card";
import { DailyChallenge } from "@/components/dashboard/daily-challenge";
import { Reveal } from "@/components/shared/reveal";
import { SessionSummary } from "@/components/dashboard/session-summary";
import { levelForXp } from "@/lib/game/levels";

export const metadata: Metadata = {
  title: "Detective dashboard",
  description:
    "Preview your detective workspace, investigations, and achievements.",
};
const { detective, cases, achievements, dailyChallenge } = dashboardData;
const featured = cases.find(
  (item) => item.id === dashboardData.featuredCaseId,
)!;
const available = cases.filter((item) => item.status === "available");
const inProgress = cases.filter((item) => item.status === "in-progress");
const completed = cases.filter((item) => item.status === "completed");

export default function DashboardPage() {
  return (
    <main id="main" className="container dashboard-layout">
      <DashboardSidebar />
      <div className="dashboard-main">
        <div className="dashboard-topline">
          <div>
            <div className="section-kicker">
              <span /> Detective workspace
            </div>
            <h1>Welcome back, detective.</h1>
            <p>Your next lead is waiting in the evidence.</p>
          </div>
          <span className="sample-label">Sample dashboard · preview data</span>
        </div>
        <Reveal entrance>
          <section className="profile-strip" aria-labelledby="profile-title">
            <div className="profile-identity">
              <span className="profile-avatar" aria-hidden="true">
                <Fingerprint size={30} />
              </span>
              <div>
                <span className="micro-label">Detective profile</span>
                <h2 id="profile-title">{detective.name}</h2>
                <p>
                  <ShieldCheck size={15} aria-hidden="true" /> {detective.rank}
                </p>
              </div>
            </div>
            <div className="profile-progress">
              <div className="level-line">
                <span>Level {detective.level}</span>
                <span>
                  {detective.xp} / {detective.nextLevelXp} XP
                </span>
              </div>
              <div
                className="progress-track"
                role="progressbar"
                aria-valuenow={detective.xp}
                aria-valuemin={levelForXp(detective.xp).currentLevelXp}
                aria-valuemax={detective.nextLevelXp}
                aria-label="Experience toward next level"
              >
                <span
                  style={{ width: `${Math.min(100, detectorPercent())}%` }}
                />
              </div>
              <span className="progress-note">
                {detective.nextLevelXp - detective.xp} XP to level{" "}
                {detective.level + 1}
              </span>
            </div>
            <div className="profile-stat">
              <strong>
                {detective.completedCases.toString().padStart(2, "0")}
              </strong>
              <span>Cases closed</span>
            </div>
          </section>
        </Reveal>
        <Reveal entrance>
          <SessionSummary />
        </Reveal>
        <section className="dashboard-section" aria-labelledby="featured-title">
          <div className="dashboard-section-heading">
            <div>
              <span className="micro-label">Featured investigation</span>
              <h2 id="featured-title">Your next case</h2>
            </div>
          </div>
          <Reveal>
            <article className="featured-case">
              <div className="featured-content">
                <span className="featured-file">
                  CASE FILE / 001 <span className="status-dot" />
                </span>
                <DifficultyBadge difficulty={featured.difficulty} />
                <h3>{featured.title}</h3>
                <p>{featured.setting}</p>
                <div className="featured-meta">
                  <span>
                    <Clock3 size={15} aria-hidden="true" /> {featured.duration}
                  </span>
                  <span>
                    <BadgeCheck size={15} aria-hidden="true" />{" "}
                    {featured.evidence} records
                  </span>
                </div>
                <Link href="/briefing" className="button button-primary">
                  View case briefing <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
              <div className="featured-scene" aria-hidden="true">
                <span className="featured-stamp">CONFIDENTIAL</span>
                <span className="featured-lens">
                  <Fingerprint size={94} strokeWidth={0.7} />
                </span>
                <span className="featured-coordinate">
                  51° 30′ N / 00° 07′ W
                </span>
              </div>
            </article>
          </Reveal>
        </section>
        <section
          id="cases"
          className="dashboard-section"
          aria-labelledby="cases-title"
        >
          <div className="dashboard-section-heading">
            <div>
              <span className="micro-label">Case library</span>
              <h2 id="cases-title">Available cases</h2>
            </div>
            <span className="section-count">0{available.length} files</span>
          </div>
          <div className="case-grid">
            {available.map((item) => (
              <CaseCard key={item.id} caseFile={item} />
            ))}
          </div>
        </section>
        <div className="dashboard-duo">
          <section
            id="continue"
            className="dashboard-section"
            aria-labelledby="continue-title"
          >
            <div className="dashboard-section-heading">
              <div>
                <span className="micro-label">In the field</span>
                <h2 id="continue-title">Continue investigation</h2>
              </div>
            </div>
            {inProgress.map((item) => (
              <article className="dashboard-card compact-case" key={item.id}>
                <div className="compact-case-heading">
                  <span className="card-icon">
                    <Fingerprint size={20} aria-hidden="true" />
                  </span>
                  <span className="case-index">IN PROGRESS · SAMPLE</span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.setting}</p>
                <div className="level-line">
                  <span>Evidence reviewed</span>
                  <span>{item.progress}%</span>
                </div>
                <div className="progress-track">
                  <span style={{ width: `${item.progress}%` }} />
                </div>
                <Link
                  className="preview-note"
                  href={`/cases/${item.id}/investigation`}
                >
                  <ArrowRight size={14} aria-hidden="true" /> Open investigation
                  workspace
                </Link>
              </article>
            ))}
          </section>
          <section
            id="completed"
            className="dashboard-section"
            aria-labelledby="completed-title"
          >
            <div className="dashboard-section-heading">
              <div>
                <span className="micro-label">Archive</span>
                <h2 id="completed-title">Completed cases</h2>
              </div>
            </div>
            <div className="dashboard-card completed-list">
              {completed.map((item) => (
                <div className="completed-row" key={item.id}>
                  <span className="completed-check">
                    <CircleCheck size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>
                      {item.difficulty} · {item.evidence} records
                    </p>
                  </div>
                  <span className="completed-status">Closed</span>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="dashboard-duo dashboard-bottom">
          <DailyChallenge challenge={dailyChallenge} />
          <section
            id="achievements"
            className="dashboard-card achievement-card"
            aria-labelledby="achievements-title"
          >
            <div className="dashboard-card-header">
              <span className="card-icon">
                <Trophy size={19} aria-hidden="true" />
              </span>
              <span className="micro-label">Milestones</span>
            </div>
            <h2 id="achievements-title">Achievements</h2>
            <p>Clues found. Cases closed. More to uncover.</p>
            <div className="achievement-list">
              {achievements.map((item) => (
                <div
                  className={`achievement-row ${item.earned ? "earned" : "locked"}`}
                  key={item.id}
                >
                  <span className="achievement-symbol">
                    {item.earned ? (
                      <Sparkles size={18} aria-hidden="true" />
                    ) : (
                      <LockKeyhole size={18} aria-hidden="true" />
                    )}
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.description}</small>
                  </div>
                  <span className="achievement-state">
                    {item.earned ? "Earned" : "Locked"}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="dashboard-disclaimer">
          <LockKeyhole size={15} aria-hidden="true" /> Profile and case lists
          are sample data. The session record above reflects temporary gameplay
          in this browser view.
        </div>
      </div>
    </main>
  );
}
function detectorPercent() {
  return levelForXp(detective.xp).percent;
}

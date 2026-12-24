"use client";
import { useState } from "react";
import { ArrowRight, CalendarDays, Sparkles } from "lucide-react";
import type { DetectiveDashboardData } from "@/data/dashboard";

export function DailyChallenge({
  challenge,
}: {
  challenge: DetectiveDashboardData["dailyChallenge"];
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <section
      id="daily-challenge"
      className="dashboard-card daily-card"
      aria-labelledby="daily-title"
    >
      <div className="dashboard-card-header">
        <span className="card-icon">
          <CalendarDays size={19} aria-hidden="true" />
        </span>
        <span className="daily-label">Daily challenge · preview</span>
        <span className="xp-pill">
          <Sparkles size={13} aria-hidden="true" /> +{challenge.rewardXp} XP
        </span>
      </div>
      <h2 id="daily-title">{challenge.title}</h2>
      <p>{challenge.description}</p>
      {revealed ? (
        <div className="challenge-prompt" role="status">
          <span>Investigation prompt</span>
          <p>{challenge.prompt}</p>
          <small>Challenge solving arrives in a later phase.</small>
        </div>
      ) : (
        <button
          className="button button-outline challenge-button"
          type="button"
          onClick={() => setRevealed(true)}
        >
          Reveal prompt <ArrowRight size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

"use client";

import { BadgeCheck, Trophy } from "lucide-react";
import { useGameSession } from "@/components/shared/game-session-provider";
import { levelForXp } from "@/lib/game/levels";
import { totalXp } from "@/lib/game/session";
import { achievementStates } from "@/lib/game/session";
import { AchievementIcon } from "@/components/shared/achievement-icon";

export function SessionSummary() {
  const { state, mode, syncError, retrySession } = useGameSession();
  const level = levelForXp(totalXp(state));
  const completed = Object.values(state.cases).filter(
    (item) => item.completion,
  ).length;
  return (
    <section
      className="dashboard-session-summary"
      aria-labelledby="session-summary-title"
    >
      <div>
        <span className="micro-label">
          {mode === "authenticated"
            ? "Saved detective record · Supabase"
            : "Current browser session · actual gameplay"}
        </span>
        <h2 id="session-summary-title">Your field record</h2>
        <p>
          {mode === "authenticated"
            ? "Your investigation rewards are restored when you sign in."
            : mode === "loading"
              ? "Restoring your detective record…"
              : mode === "error"
                ? syncError
                : "Temporary progress from investigations played in this view. Reloading clears it."}
        </p>
        {syncError && (
          <div>
            {mode === "authenticated" && <p role="status">{syncError}</p>}
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => void retrySession()}
            >
              Retry saved progress
            </button>
          </div>
        )}
      </div>
      <div className="dashboard-session-stats">
        <span>
          <strong>{level.totalXp}</strong> XP
        </span>
        <span>
          <strong>{level.level}</strong> Level · {level.rank}
        </span>
        <span>
          <strong>{completed}</strong> cases closed
        </span>
        <span>
          <BadgeCheck size={15} aria-hidden="true" />
          <strong>{state.unlockedAchievementIds.length}</strong> achievements
        </span>
      </div>
      <div className="session-level-progress">
        <span>
          {level.xpIntoLevel} / 250 XP toward level {level.level + 1}
        </span>
        <div
          className="progress-track"
          role="progressbar"
          aria-valuenow={level.xpIntoLevel}
          aria-valuemin={0}
          aria-valuemax={250}
          aria-label="Session XP toward next level"
        >
          <span style={{ width: `${level.percent}%` }} />
        </div>
      </div>
      <details className="session-achievements">
        <summary>View session achievements</summary>
        <ul>
          {achievementStates(state).map(({ achievement, unlocked }) => (
            <li key={achievement.id} className={unlocked ? "is-unlocked" : ""}>
              <AchievementIcon name={achievement.icon} />
              <span>
                <strong>{achievement.name}</strong>
                <small>{achievement.description}</small>
              </span>
              <em>{unlocked ? "Unlocked" : "Locked"}</em>
            </li>
          ))}
        </ul>
      </details>
      {completed > 0 && (
        <Trophy
          className="dashboard-session-mark"
          size={30}
          aria-hidden="true"
        />
      )}
    </section>
  );
}

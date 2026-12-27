"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, BadgeCheck, Trophy } from "lucide-react";
import { achievementCatalog } from "@/data/achievements";
import { AchievementIcon } from "@/components/shared/achievement-icon";
import { levelForXp } from "@/lib/game/levels";
import { totalXp } from "@/lib/game/session";
import type { CaseSession, GameSession } from "@/types/game";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";

export function CaseCompletionPanel({
  title,
  currentCase,
  game,
}: {
  title: string;
  currentCase: CaseSession;
  game: GameSession;
}) {
  const reduced = useReducedMotion();
  const completion = currentCase.completion;
  if (!completion) return null;
  const level = levelForXp(totalXp(game));
  const unlocked = achievementCatalog.filter((item) =>
    currentCase.unlockedAchievementIds.includes(item.id),
  );
  return (
    <motion.section
      className="case-completion-panel"
      aria-labelledby="completion-title"
      initial={reduced ? false : { opacity: 0.75, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduced ? 0 : motionTiming.reveal,
        ease: motionEase,
      }}
    >
      <div className="completion-topline">
        <span>
          <BadgeCheck size={17} aria-hidden="true" /> CASE CLOSED / SESSION
          RECORD
        </span>
        <Trophy size={23} aria-hidden="true" />
      </div>
      <h2 id="completion-title">Investigation complete</h2>
      <p className="completion-case-title">{title}</p>
      <p className="completion-summary">
        All required discoveries were confirmed. These rewards belong to your
        current browser session.
      </p>
      <div className="completion-stats">
        <div>
          <strong>{completion.objectivesCompleted}</strong>
          <span>Objectives</span>
        </div>
        <div>
          <strong>{completion.hintsUsed}</strong>
          <span>Hints used</span>
        </div>
        <div>
          <strong>{completion.sqlAttempts}</strong>
          <span>SQL attempts</span>
        </div>
        <div>
          <strong>+{completion.xpEarned}</strong>
          <span>XP earned</span>
        </div>
      </div>
      <motion.div
        className="completion-score"
        initial={reduced ? false : { opacity: 0.75 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: reduced ? 0 : motionTiming.reveal,
          delay: reduced ? 0 : 0.05,
        }}
      >
        <div>
          <span>Final case score</span>
          <strong>
            {completion.score.total}
            <small> / 1,000</small>
          </strong>
        </div>
        <div className="completion-score-lines">
          <span>Objectives {completion.score.objectives}/600</span>
          <span>Hints {completion.score.hints}/150</span>
          <span>Focused checks {completion.score.queryEfficiency}/150</span>
          <span>Case completion {completion.score.completion}/100</span>
        </div>
      </motion.div>
      <div className="completion-foot">
        <div>
          <span className="micro-label">Detective level</span>
          <strong>
            Level {level.level} · {level.rank}
          </strong>
          <small>{level.totalXp} cumulative XP this session</small>
        </div>
        <Link href="/dashboard" className="button button-outline button-small">
          View session dashboard <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
      <motion.div
        className="completion-achievements"
        initial={reduced ? false : { opacity: 0.75 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: reduced ? 0 : motionTiming.reveal,
          delay: reduced ? 0 : 0.1,
        }}
      >
        <h3>Achievements unlocked during this case</h3>
        {unlocked.length ? (
          <ul>
            {unlocked.map((item) => (
              <li key={item.id}>
                <AchievementIcon name={item.icon} size={15} />
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.description}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>No new achievements this case.</p>
        )}
      </motion.div>
    </motion.section>
  );
}

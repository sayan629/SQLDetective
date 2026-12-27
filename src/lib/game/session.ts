import {
  achievementCatalog,
  builtinJoinObjectiveIds,
} from "../../data/achievements.ts";
import { createHintProgress, revealHint } from "../hints/progression.ts";
import {
  createProgress,
  submitObjectiveResult,
} from "../objectives/validation.ts";
import {
  calculateCaseScore,
  calculateObjectiveXp,
  XP_RULES,
} from "./scoring.ts";
import type {
  AchievementState,
  AchievementCriterion,
  CaseMetrics,
  CaseSession,
  GameSession,
} from "../../types/game";
import type { InvestigationHint } from "../../types/hints";
import type {
  InvestigationObjective,
  ObjectiveFeedback,
} from "../../types/objectives";
import type { QueryResult } from "../../types/sql-engine";

export function createGameSession(): GameSession {
  return { cases: {}, unlockedAchievementIds: [] };
}

export function createCaseSession(caseId: string): CaseSession {
  return {
    progress: createProgress(caseId),
    hints: createHintProgress(caseId),
    metrics: {
      sqlAttempts: 0,
      successfulQueries: 0,
      uniqueQueries: [],
      joinQueries: 0,
      validationAttempts: 0,
      attemptsByObjective: {},
    },
    objectiveXp: {},
    caseXp: 0,
    completion: null,
    unlockedAchievementIds: [],
  };
}

export function caseSession(state: GameSession, caseId: string): CaseSession {
  return state.cases[caseId] ?? createCaseSession(caseId);
}

export function totalXp(state: GameSession): number {
  return Object.values(state.cases).reduce(
    (sum, current) =>
      sum +
      Object.values(current.objectiveXp).reduce((part, xp) => part + xp, 0) +
      current.caseXp,
    0,
  );
}

export function achievementStates(
  state: GameSession,
): readonly AchievementState[] {
  return achievementCatalog.map((achievement) => ({
    achievement,
    unlocked: state.unlockedAchievementIds.includes(achievement.id),
  }));
}

function criterionMet(
  criterion: AchievementCriterion,
  state: GameSession,
): boolean {
  const cases = Object.values(state.cases);
  const completedCases = cases.filter((item) => item.completion);
  switch (criterion.kind) {
    case "objectives":
      return (
        cases.reduce(
          (count, item) => count + item.progress.completedObjectiveIds.length,
          0,
        ) >= criterion.minimum
      );
    case "cases":
      return completedCases.length >= criterion.minimum;
    case "hint-free-case":
      return completedCases.some((item) => item.completion?.hintsUsed === 0);
    case "unique-queries":
      return (
        new Set(cases.flatMap((item) => item.metrics.uniqueQueries)).size >=
        criterion.minimum
      );
    case "join-queries":
      return (
        cases.reduce((count, item) => count + item.metrics.joinQueries, 0) >=
        criterion.minimum
      );
    // Guest previews use local completions only. They never write verified events.
    case "verified-objectives":
      return (
        new Set(cases.flatMap((item) => item.progress.completedObjectiveIds))
          .size >= criterion.minimum
      );
    case "join-designated-objectives":
      return (
        new Set(
          cases
            .flatMap((item) => item.progress.completedObjectiveIds)
            .filter((id) => builtinJoinObjectiveIds.includes(id)),
        ).size >= criterion.minimum
      );
    case "evidence":
      return (
        cases.reduce(
          (count, item) => count + item.progress.discoveredEvidenceIds.length,
          0,
        ) >= criterion.minimum
      );
    case "perfect-case":
      return completedCases.some(
        (item) => item.completion?.score.total === 1000,
      );
  }
}

function withAchievements(state: GameSession, caseId: string): GameSession {
  const newlyUnlocked = achievementCatalog
    .filter(
      (item) =>
        !state.unlockedAchievementIds.includes(item.id) &&
        criterionMet(item.criterion, state),
    )
    .map((item) => item.id);
  if (!newlyUnlocked.length) return state;
  const current = caseSession(state, caseId);
  return {
    cases: {
      ...state.cases,
      [caseId]: {
        ...current,
        unlockedAchievementIds: [
          ...current.unlockedAchievementIds,
          ...newlyUnlocked,
        ],
      },
    },
    unlockedAchievementIds: [...state.unlockedAchievementIds, ...newlyUnlocked],
  };
}

export function recordSqlAttempt(
  state: GameSession,
  caseId: string,
  query: string,
  successful: boolean,
): GameSession {
  const current = caseSession(state, caseId);
  const normalized = query.trim().replace(/\s+/g, " ").toLowerCase();
  const isNew =
    successful && !current.metrics.uniqueQueries.includes(normalized);
  const metrics: CaseMetrics = {
    ...current.metrics,
    sqlAttempts: current.metrics.sqlAttempts + 1,
    successfulQueries: current.metrics.successfulQueries + (successful ? 1 : 0),
    uniqueQueries: isNew
      ? [...current.metrics.uniqueQueries, normalized]
      : current.metrics.uniqueQueries,
    joinQueries:
      current.metrics.joinQueries +
      (isNew && /\bjoin\b/i.test(normalized) ? 1 : 0),
  };
  return {
    ...state,
    cases: { ...state.cases, [caseId]: { ...current, metrics } },
  };
}

export function recordHintReveal(
  state: GameSession,
  caseId: string,
  objectiveHints: readonly InvestigationHint[],
  hintId: string,
): GameSession {
  const current = caseSession(state, caseId);
  const revealed = revealHint(current.hints, objectiveHints, hintId);
  if (revealed.outcome !== "revealed") return state;
  return {
    ...state,
    cases: {
      ...state.cases,
      [caseId]: { ...current, hints: revealed.progress },
    },
  };
}

export interface SubmissionUpdate {
  state: GameSession;
  feedback: ObjectiveFeedback;
}

export function recordObjectiveSubmission(
  state: GameSession,
  objective: InvestigationObjective,
  objectives: readonly InvestigationObjective[],
  result: QueryResult,
  verifiedOutcome?: "correct" | "incorrect" | "incomplete" | "empty",
): SubmissionUpdate {
  const current = caseSession(state, objective.caseId);
  const feedback = submitObjectiveResult(
    objective,
    objectives,
    current.progress,
    result,
    verifiedOutcome,
  );
  if (feedback.outcome === "already-completed" || feedback.outcome === "locked")
    return { state, feedback };
  const attemptsForObjective =
    (current.metrics.attemptsByObjective[objective.id] ?? 0) + 1;
  const metrics: CaseMetrics = {
    ...current.metrics,
    validationAttempts: current.metrics.validationAttempts + 1,
    attemptsByObjective: {
      ...current.metrics.attemptsByObjective,
      [objective.id]: attemptsForObjective,
    },
  };
  const completed =
    feedback.outcome === "correct" || feedback.outcome === "case-solved";
  const hintsUsedForObjective = current.hints.revealedHintIds.filter((id) =>
    id.startsWith(`${objective.id}-hint-`),
  ).length;
  const xp =
    completed && current.objectiveXp[objective.id] === undefined
      ? calculateObjectiveXp(hintsUsedForObjective, attemptsForObjective)
      : 0;
  const objectiveXp = xp
    ? { ...current.objectiveXp, [objective.id]: xp }
    : current.objectiveXp;
  const caseXp =
    feedback.outcome === "case-solved" && !current.completion
      ? XP_RULES.caseCompletion
      : current.caseXp;
  const hintsUsed = current.hints.revealedHintIds.length;
  const completion =
    feedback.outcome === "case-solved" && !current.completion
      ? {
          score: calculateCaseScore(
            objectives.filter((item) => item.mandatory).length,
            feedback.progress.completedObjectiveIds.length,
            hintsUsed,
            metrics,
            true,
          ),
          hintsUsed,
          sqlAttempts: metrics.sqlAttempts,
          validationAttempts: metrics.validationAttempts,
          objectivesCompleted: feedback.progress.completedObjectiveIds.length,
          xpEarned:
            Object.values(objectiveXp).reduce((sum, value) => sum + value, 0) +
            caseXp,
        }
      : current.completion;
  const updated: CaseSession = {
    ...current,
    progress: feedback.progress,
    metrics,
    objectiveXp,
    caseXp,
    completion,
  };
  const next = withAchievements(
    { ...state, cases: { ...state.cases, [objective.caseId]: updated } },
    objective.caseId,
  );
  return { state: next, feedback };
}

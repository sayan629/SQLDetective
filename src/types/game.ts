import type { HintProgress } from "@/types/hints";
import type { InvestigationProgress } from "@/types/objectives";
import type { QueryResult } from "@/types/sql-engine";

export interface VerifiedSubmissionInput {
  challengeId: string;
  requestId: string;
  caseId: string;
  caseVersion: string;
  objectiveId: string;
  columns: QueryResult["columns"];
  rows: QueryResult["rows"];
  truncated: boolean;
}

export type VerifiedOutcome =
  | "correct"
  | "case-solved"
  | "incorrect"
  | "incomplete"
  | "empty"
  | "truncated"
  | "locked"
  | "already-completed"
  | "request_conflict"
  | "rate_limited"
  | "submission_busy"
  | "challenge_expired"
  | "challenge_consumed"
  | "challenge_mismatch"
  | "stale_version"
  | "case_unavailable"
  | "objective_unavailable"
  | "account_unavailable"
  | "invalid_payload"
  | "payload_too_large"
  | "row_limit_exceeded";

export interface VerifiedSubmissionResponse {
  outcome: VerifiedOutcome;
  xp_awarded?: number;
  case_completion_xp?: number;
  score?: number | null;
  level?: number;
  new_achievements?: string[];
  retry_after_seconds?: number;
  reason?: string;
}

export interface SubmissionChallenge {
  challengeId: string;
  requestId: string;
  caseVersion: string;
}

export interface CaseMetrics {
  sqlAttempts: number;
  successfulQueries: number;
  uniqueQueries: readonly string[];
  joinQueries: number;
  validationAttempts: number;
  attemptsByObjective: Readonly<Record<string, number>>;
}

export interface CaseScore {
  objectives: number;
  hints: number;
  queryEfficiency: number;
  completion: number;
  total: number;
}

export interface CaseCompletion {
  score: CaseScore;
  hintsUsed: number;
  sqlAttempts: number;
  validationAttempts: number;
  objectivesCompleted: number;
  xpEarned: number;
}

export interface CaseSession {
  progress: InvestigationProgress;
  hints: HintProgress;
  metrics: CaseMetrics;
  objectiveXp: Readonly<Record<string, number>>;
  caseXp: number;
  completion: CaseCompletion | null;
  unlockedAchievementIds: readonly string[];
}

export interface GameSession {
  cases: Readonly<Record<string, CaseSession>>;
  unlockedAchievementIds: readonly string[];
}

export type AchievementIcon =
  | "search"
  | "folder-check"
  | "lightbulb-off"
  | "database"
  | "git-merge"
  | "archive"
  | "badge-check"
  | "trophy";
export type AchievementRarity = "common" | "uncommon" | "rare" | "legendary";
export type AchievementCriterion =
  | { kind: "objectives"; minimum: number }
  | { kind: "cases"; minimum: number }
  | { kind: "hint-free-case" }
  | { kind: "unique-queries"; minimum: number }
  | { kind: "join-queries"; minimum: number }
  | { kind: "verified-objectives"; minimum: number }
  | { kind: "join-designated-objectives"; minimum: number }
  | { kind: "evidence"; minimum: number }
  | { kind: "perfect-case" };

export interface AchievementDefinition {
  id: string;
  name: string;
  description: string;
  icon: AchievementIcon;
  criterion: AchievementCriterion;
  rarity?: AchievementRarity;
}

export interface AchievementState {
  achievement: AchievementDefinition;
  unlocked: boolean;
}

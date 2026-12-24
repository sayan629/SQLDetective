import type { HintProgress } from "@/types/hints";
import type { InvestigationProgress } from "@/types/objectives";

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

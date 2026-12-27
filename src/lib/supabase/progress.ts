import type { SupabaseClient } from "@supabase/supabase-js";
import { getCaseObjectives } from "@/data/player-objectives";
import { createCaseSession } from "@/lib/game/session";
import type { CaseSession, GameSession } from "@/types/game";

interface CaseRow {
  case_id: string;
  status: string;
  score: number | null;
  xp_earned: number;
  sql_attempts: number;
  validation_attempts: number;
  hint_count: number;
  objective_points: number | null;
  hint_points: number | null;
  query_points: number | null;
  completion_points: number | null;
  completion_hints_used: number | null;
  completion_sql_attempts: number | null;
  completion_validation_attempts: number | null;
  completion_objectives: number | null;
}
interface ObjectiveRow {
  case_id: string;
  objective_id: string;
  status: string;
  hints_revealed: number;
  validation_attempts: number;
  xp_awarded: number;
}
interface AchievementRow {
  achievement_id: string;
  case_id: string | null;
}

export async function loadPersistedGame(
  client: SupabaseClient,
  userId: string,
): Promise<GameSession> {
  const [casesResponse, objectivesResponse, achievementsResponse] =
    await Promise.all([
      client
        .from("case_progress")
        .select(
          "case_id,status,score,xp_earned,sql_attempts,validation_attempts,hint_count,objective_points,hint_points,query_points,completion_points,completion_hints_used,completion_sql_attempts,completion_validation_attempts,completion_objectives",
        )
        .eq("user_id", userId),
      client
        .from("objective_progress")
        .select(
          "case_id,objective_id,status,hints_revealed,validation_attempts,xp_awarded",
        )
        .eq("user_id", userId),
      client
        .from("user_achievements")
        .select("achievement_id,case_id")
        .eq("user_id", userId),
    ]);
  const error =
    casesResponse.error ??
    objectivesResponse.error ??
    achievementsResponse.error;
  if (error) throw new Error(error.message);
  const caseRows = (casesResponse.data ?? []) as CaseRow[];
  const objectiveRows = (objectivesResponse.data ?? []) as ObjectiveRow[];
  const achievementRows = (achievementsResponse.data ?? []) as AchievementRow[];
  return reconstructGame(caseRows, objectiveRows, achievementRows);
}

function groupByCase<T extends { case_id: string | null }>(
  rows: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (row.case_id === null) continue;
    const group = groups.get(row.case_id);
    if (group) group.push(row);
    else groups.set(row.case_id, [row]);
  }
  return groups;
}

export function reconstructGame(
  caseRows: CaseRow[],
  objectiveRows: ObjectiveRow[],
  achievementRows: AchievementRow[],
): GameSession {
  const objectivesByCase = groupByCase(objectiveRows);
  const achievementsByCase = groupByCase(achievementRows);
  const cases: Record<string, CaseSession> = {};
  for (const row of caseRows) {
    const initial = createCaseSession(row.case_id);
    const objectives = objectivesByCase.get(row.case_id) ?? [];
    const completed = objectives.filter((item) => item.status === "completed");
    const definitions = getCaseObjectives(row.case_id);
    const discoveredEvidenceIds = completed.flatMap(
      (item) =>
        definitions.find((definition) => definition.id === item.objective_id)
          ?.unlocksEvidence ?? [],
    );
    const revealedHintIds = objectives.flatMap((item) =>
      Array.from(
        { length: Math.min(3, Math.max(0, item.hints_revealed)) },
        (_, index) => `${item.objective_id}-hint-${index + 1}`,
      ),
    );
    const objectiveXp = Object.fromEntries(
      completed.map((item) => [item.objective_id, item.xp_awarded]),
    );
    const score =
      row.status === "completed"
        ? {
            objectives: row.objective_points ?? 600,
            hints: row.hint_points ?? 150,
            queryEfficiency: row.query_points ?? 150,
            completion: row.completion_points ?? 100,
            total: row.score ?? 0,
          }
        : null;
    cases[row.case_id] = {
      ...initial,
      progress: {
        caseId: row.case_id,
        completedObjectiveIds: completed.map((item) => item.objective_id),
        discoveredEvidenceIds,
      },
      hints: { caseId: row.case_id, revealedHintIds },
      metrics: {
        ...initial.metrics,
        sqlAttempts: row.sql_attempts,
        validationAttempts: row.validation_attempts,
        attemptsByObjective: Object.fromEntries(
          objectives.map((item) => [
            item.objective_id,
            item.validation_attempts,
          ]),
        ),
      },
      objectiveXp,
      caseXp: score
        ? Math.max(
            0,
            row.xp_earned -
              Object.values(objectiveXp).reduce((sum, xp) => sum + xp, 0),
          )
        : 0,
      completion: score
        ? {
            score,
            hintsUsed: row.completion_hints_used ?? row.hint_count,
            sqlAttempts: row.completion_sql_attempts ?? row.sql_attempts,
            validationAttempts:
              row.completion_validation_attempts ?? row.validation_attempts,
            objectivesCompleted: row.completion_objectives ?? completed.length,
            xpEarned: row.xp_earned,
          }
        : null,
      unlockedAchievementIds: (achievementsByCase.get(row.case_id) ?? []).map(
        (item) => item.achievement_id,
      ),
    };
  }
  return {
    cases,
    unlockedAchievementIds: achievementRows.map((item) => item.achievement_id),
  };
}

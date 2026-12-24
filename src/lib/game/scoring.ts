import type { CaseMetrics, CaseScore } from "../../types/game";

export const SCORE_RULES = {
  objectivePool: 600,
  hintPool: 150,
  queryPool: 150,
  completion: 100,
  hintCost: 10,
  hintFloor: 60,
  extraCheckCost: 10,
  queryFloor: 90,
  freeChecksPerObjective: 2,
} as const;

export const XP_RULES = {
  objective: 100,
  caseCompletion: 200,
  noHintObjective: 25,
  efficientObjective: 20,
  accurateObjective: 20,
} as const;

export function calculateObjectiveXp(
  hintsUsed: number,
  checksForObjective: number,
): number {
  return (
    XP_RULES.objective +
    (hintsUsed === 0 ? XP_RULES.noHintObjective : 0) +
    (checksForObjective <= SCORE_RULES.freeChecksPerObjective
      ? XP_RULES.efficientObjective
      : 0) +
    (checksForObjective === 1 ? XP_RULES.accurateObjective : 0)
  );
}

export function calculateCaseScore(
  totalObjectives: number,
  completedObjectives: number,
  hintsUsed: number,
  metrics: CaseMetrics,
  solved: boolean,
): CaseScore {
  const objectives =
    totalObjectives > 0
      ? Math.round(
          (SCORE_RULES.objectivePool *
            Math.min(completedObjectives, totalObjectives)) /
            totalObjectives,
        )
      : 0;
  const hints = Math.max(
    SCORE_RULES.hintFloor,
    SCORE_RULES.hintPool - Math.max(0, hintsUsed) * SCORE_RULES.hintCost,
  );
  const extraChecks = Math.max(
    0,
    metrics.validationAttempts -
      totalObjectives * SCORE_RULES.freeChecksPerObjective,
  );
  const queryEfficiency = Math.max(
    SCORE_RULES.queryFloor,
    SCORE_RULES.queryPool - extraChecks * SCORE_RULES.extraCheckCost,
  );
  const completion = solved ? SCORE_RULES.completion : 0;
  return {
    objectives,
    hints,
    queryEfficiency,
    completion,
    total: objectives + hints + queryEfficiency + completion,
  };
}

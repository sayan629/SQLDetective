import type {
  HintProgress,
  HintRevealResult,
  InvestigationHint,
} from "../../types/hints";

export function createHintProgress(caseId: string): HintProgress {
  return { caseId, revealedHintIds: [] };
}

export function revealedHints(
  progress: HintProgress,
  objectiveHints: readonly InvestigationHint[],
): readonly InvestigationHint[] {
  return objectiveHints.filter((hint) =>
    progress.revealedHintIds.includes(hint.id),
  );
}

export function revealHint(
  progress: HintProgress,
  objectiveHints: readonly InvestigationHint[],
  hintId: string,
): HintRevealResult {
  const hint = objectiveHints.find(
    (item) => item.id === hintId && item.caseId === progress.caseId,
  );
  if (!hint) return { outcome: "unknown-hint", progress };
  if (progress.revealedHintIds.includes(hint.id))
    return { outcome: "already-revealed", progress };
  const next = objectiveHints.find(
    (item) =>
      item.caseId === progress.caseId &&
      !progress.revealedHintIds.includes(item.id),
  );
  if (next?.id !== hint.id) return { outcome: "out-of-order", progress };
  return {
    outcome: "revealed",
    progress: {
      caseId: progress.caseId,
      revealedHintIds: [...progress.revealedHintIds, hint.id],
    },
  };
}

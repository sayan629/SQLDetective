export type HintLevel = 1 | 2 | 3;

export interface InvestigationHint {
  id: string;
  caseId: string;
  objectiveId: string;
  level: HintLevel;
  title: string;
  content: string;
  sqlConcept?: string;
  exampleQuery?: string;
  revealOrder: number;
}

export interface HintProgress {
  caseId: string;
  revealedHintIds: readonly string[];
}

export type HintRevealOutcome =
  "revealed" | "already-revealed" | "out-of-order" | "unknown-hint";

export interface HintRevealResult {
  outcome: HintRevealOutcome;
  progress: HintProgress;
}

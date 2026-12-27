import type { CaseDifficulty } from "@/data/cases";
import type { SqlCell } from "@/types/sql-engine";

export type ResultValueKind = "text" | "number" | "boolean" | "timestamp";

export interface ExpectedColumn {
  name: string;
  aliases?: readonly string[];
  kind: ResultValueKind;
}

export interface ResultSpecification {
  columns: readonly ExpectedColumn[];
  rows: readonly (readonly SqlCell[])[];
  ordered?: boolean;
}

export interface InvestigationObjective {
  id: string;
  caseId: string;
  title: string;
  description: string;
  difficulty: CaseDifficulty;
  instructions: string;
  requiredEvidence: readonly string[];
  unlocksEvidence: readonly string[];
  requiresObjectiveIds: readonly string[];
  mandatory: boolean;
  expected?: ResultSpecification;
}

export interface InvestigationProgress {
  caseId: string;
  completedObjectiveIds: readonly string[];
  discoveredEvidenceIds: readonly string[];
}

export type ObjectiveStatus = "locked" | "available" | "completed";
export type ValidationOutcome =
  | "correct"
  | "incorrect"
  | "incomplete"
  | "empty"
  | "already-completed"
  | "locked"
  | "case-solved";

export interface ObjectiveFeedback {
  outcome: ValidationOutcome;
  message: string;
  progress: InvestigationProgress;
}

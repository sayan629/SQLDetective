import type {
  InvestigationObjective,
  InvestigationProgress,
  ObjectiveFeedback,
  ObjectiveStatus,
  ResultSpecification,
  ResultValueKind,
  ValidationOutcome,
} from "../../types/objectives";
import type { QueryResult, SqlCell } from "../../types/sql-engine";

function columnKind(type: string): ResultValueKind | "unknown" {
  const value = type.toLowerCase();
  if (/int|float|double|decimal|numeric|hugeint/.test(value)) return "number";
  if (/bool/.test(value)) return "boolean";
  if (/timestamp|date|time/.test(value)) return "timestamp";
  if (/utf8|string|varchar|char|text/.test(value)) return "text";
  return "unknown";
}

function sameValue(
  left: SqlCell,
  right: SqlCell,
  kind: ResultValueKind,
): boolean {
  if (left === null || right === null) return left === right;
  if (kind === "number")
    return (
      typeof left === "number" &&
      typeof right === "number" &&
      Number.isFinite(left) &&
      Number.isFinite(right) &&
      Object.is(left, right)
    );
  if (kind === "boolean")
    return (
      typeof left === "boolean" && typeof right === "boolean" && left === right
    );
  return (
    typeof left === "string" && typeof right === "string" && left === right
  );
}

function sameRow(
  left: readonly SqlCell[],
  right: readonly SqlCell[],
  specification: ResultSpecification,
): boolean {
  return (
    left.length === right.length &&
    left.every((cell, index) =>
      sameValue(cell, right[index], specification.columns[index].kind),
    )
  );
}

export function validateQueryResult(
  specification: ResultSpecification,
  result: QueryResult,
): ValidationOutcome {
  if (
    result.truncated ||
    result.columns.length !== specification.columns.length
  )
    return "incorrect";
  const indexes = specification.columns.map((expected) =>
    result.columns.findIndex(
      (actual) =>
        [expected.name, ...(expected.aliases ?? [])].some(
          (name) => name.toLowerCase() === actual.name.toLowerCase(),
        ) && columnKind(actual.type) === expected.kind,
    ),
  );
  if (
    indexes.some((index) => index < 0) ||
    new Set(indexes).size !== indexes.length
  )
    return "incorrect";
  const rows = result.rows.map((row) => indexes.map((index) => row[index]));
  if (rows.length === 0 && specification.rows.length > 0) return "empty";
  if (specification.ordered) {
    if (
      rows.length === specification.rows.length &&
      rows.every((row, index) =>
        sameRow(row, specification.rows[index], specification),
      )
    )
      return "correct";
    if (
      rows.length < specification.rows.length &&
      rows.every((row, index) =>
        sameRow(row, specification.rows[index], specification),
      )
    )
      return "incomplete";
    return "incorrect";
  }
  const unmatched = [...specification.rows];
  for (const row of rows) {
    const index = unmatched.findIndex((expected) =>
      sameRow(row, expected, specification),
    );
    if (index < 0) return "incorrect";
    unmatched.splice(index, 1);
  }
  return unmatched.length === 0 ? "correct" : "incomplete";
}

export function createProgress(caseId: string): InvestigationProgress {
  return { caseId, completedObjectiveIds: [], discoveredEvidenceIds: [] };
}

export function getObjectiveStatus(
  objective: InvestigationObjective,
  progress: InvestigationProgress,
): ObjectiveStatus {
  if (progress.completedObjectiveIds.includes(objective.id)) return "completed";
  if (
    objective.caseId !== progress.caseId ||
    objective.requiresObjectiveIds.some(
      (id) => !progress.completedObjectiveIds.includes(id),
    ) ||
    objective.requiredEvidence.some(
      (id) => !progress.discoveredEvidenceIds.includes(id),
    )
  )
    return "locked";
  return "available";
}

export function isCaseSolved(
  objectives: readonly InvestigationObjective[],
  progress: InvestigationProgress,
): boolean {
  const mandatory = objectives.filter(
    (objective) => objective.mandatory && objective.caseId === progress.caseId,
  );
  return (
    mandatory.length > 0 &&
    mandatory.every((objective) =>
      progress.completedObjectiveIds.includes(objective.id),
    )
  );
}

export function submitObjectiveResult(
  objective: InvestigationObjective,
  objectives: readonly InvestigationObjective[],
  progress: InvestigationProgress,
  result: QueryResult,
  verifiedOutcome?: "correct" | "incorrect" | "incomplete" | "empty",
): ObjectiveFeedback {
  const status = getObjectiveStatus(objective, progress);
  if (status === "completed")
    return {
      outcome: "already-completed",
      message: "This discovery is already recorded. Select another objective.",
      progress,
    };
  if (status === "locked")
    return {
      outcome: "locked",
      message:
        "Complete the earlier objectives and uncover their evidence first.",
      progress,
    };
  const outcome =
    verifiedOutcome ??
    (objective.expected
      ? validateQueryResult(objective.expected, result)
      : "incorrect");
  if (outcome === "empty")
    return {
      outcome,
      message: "The query returned no rows. Recheck your filters and joins.",
      progress,
    };
  if (outcome === "incomplete")
    return {
      outcome,
      message:
        "Some required evidence is missing from these results. Look for the remaining records.",
      progress,
    };
  if (outcome === "incorrect")
    return {
      outcome,
      message:
        "These results do not match the requested evidence. Check the columns, values, and row count.",
      progress,
    };
  const next: InvestigationProgress = {
    caseId: progress.caseId,
    completedObjectiveIds: [...progress.completedObjectiveIds, objective.id],
    discoveredEvidenceIds: [
      ...new Set([
        ...progress.discoveredEvidenceIds,
        ...objective.unlocksEvidence,
      ]),
    ],
  };
  return isCaseSolved(objectives, next)
    ? {
        outcome: "case-solved",
        message:
          "All required discoveries are recorded. Case investigation complete for this session.",
        progress: next,
      }
    : {
        outcome: "correct",
        message: "Evidence confirmed. The next objective is now available.",
        progress: next,
      };
}

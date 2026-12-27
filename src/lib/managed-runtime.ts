import type { PublicCaseDocument, DatasetTable } from "./managed-case";
import type { CaseFile } from "@/data/cases";
import type { InvestigationObjective } from "@/types/objectives";
import type { InvestigationHint, HintLevel } from "@/types/hints";

export function managedRuntime(id: string, doc: PublicCaseDocument) {
  const caseFile: CaseFile = {
    id,
    cover: doc.cover || undefined,
    title: doc.title,
    description: doc.description,
    category: "Cold case",
    difficulty: doc.difficulty,
    status: "available",
    estimatedMinutes: doc.minutes,
    victim: doc.victim,
    incident: { ...doc.incident, summary: doc.briefing },
    objectives: doc.objectives.map((o) => o.title),
    evidence: doc.tables.map((t) => ({
      name: t.name,
      description: "Investigation records",
      records: t.rows.length,
    })),
  };
  const objectives: InvestigationObjective[] = doc.objectives.map((o) => ({
    id: id + "-" + o.id,
    caseId: id,
    title: o.title,
    description: o.description,
    instructions: o.instructions,
    difficulty: doc.difficulty,
    mandatory: true,
    requiredEvidence: [],
    unlocksEvidence: [],
    requiresObjectiveIds: o.requires.map((x) => id + "-" + x),
  }));
  const hints: InvestigationHint[] = doc.objectives.flatMap((o) =>
    o.hints.map((h) => ({
      id: id + "-" + o.id + "-hint-" + h.level,
      caseId: id,
      objectiveId: id + "-" + o.id,
      level: h.level as HintLevel,
      revealOrder: h.level,
      title: "",
      content: "",
    })),
  );
  return { caseFile, objectives, hints };
}

// Only validated identifiers and enumerated types enter SQL. Values are quoted
// as literals, including embedded apostrophes.
export interface DatasetBatchLimits {
  rows: number;
  targetBytes: number;
  maxStatementBytes: number;
}

export const DATASET_BATCH_LIMITS: Readonly<DatasetBatchLimits> = {
  rows: 256,
  targetBytes: 64 * 1024,
  maxStatementBytes: 4 * 1024 * 1024,
};

export function* datasetBatches(
  tables: DatasetTable[],
  limits: Readonly<DatasetBatchLimits> = DATASET_BATCH_LIMITS,
): Generator<string> {
  if (
    !Number.isSafeInteger(limits.rows) ||
    limits.rows < 1 ||
    !Number.isSafeInteger(limits.targetBytes) ||
    limits.targetBytes < 1 ||
    !Number.isSafeInteger(limits.maxStatementBytes) ||
    limits.maxStatementBytes < limits.targetBytes
  )
    throw new RangeError("Invalid dataset batch limits.");
  const name = (s: string) => {
    if (!/^[a-z][a-z0-9_]{0,47}$/.test(s))
      throw new Error("Invalid identifier");
    return '"' + s + '"';
  };
  const types = ["INTEGER", "DOUBLE", "VARCHAR", "BOOLEAN", "TIMESTAMP"];
  const literal = (v: string | number | boolean | null) =>
    v === null
      ? "NULL"
      : typeof v === "string"
        ? "'" + v.replaceAll("'", "''") + "'"
        : typeof v === "boolean"
          ? v
            ? "TRUE"
            : "FALSE"
          : Number.isFinite(v)
            ? String(v)
            : (() => {
                throw new Error("Invalid number");
              })();
  const encoder = new TextEncoder();
  for (const t of tables) {
    const columns = t.columns
      .map((c) => {
        if (!types.includes(c.type)) throw new Error("Invalid type");
        return name(c.name) + " " + c.type;
      })
      .join(", ");
    yield "CREATE TABLE " + name(t.name) + " (" + columns + ")";
    const prefix = "INSERT INTO " + name(t.name) + " VALUES ";
    const prefixBytes = encoder.encode(prefix).length;
    let values: string[] = [];
    let bytes = prefixBytes;
    for (const row of t.rows) {
      const value = "(" + row.map(literal).join(",") + ")";
      const size = encoder.encode(value).length;
      if (prefixBytes + size > limits.maxStatementBytes)
        throw new Error("A dataset row exceeds the maximum statement size.");
      if (
        values.length &&
        (values.length >= limits.rows || bytes + 1 + size > limits.targetBytes)
      ) {
        yield prefix + values.join(",");
        values = [];
        bytes = prefixBytes;
      }
      bytes += size + (values.length ? 1 : 0);
      values.push(value);
    }
    if (values.length) yield prefix + values.join(",");
  }
}

// Retained for callers that need individual statements.
export function datasetStatements(tables: DatasetTable[]): string[] {
  return [...datasetBatches(tables, { ...DATASET_BATCH_LIMITS, rows: 1 })];
}

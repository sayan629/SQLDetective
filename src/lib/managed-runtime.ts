import type { CaseDocument, DatasetTable } from "./managed-case";
import type { CaseFile } from "@/data/cases";
import type { InvestigationObjective } from "@/types/objectives";
import type { InvestigationHint, HintLevel } from "@/types/hints";

export function managedRuntime(id: string, doc: CaseDocument) {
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
    expected: o.expected,
  }));
  const hints: InvestigationHint[] = doc.objectives.flatMap((o) =>
    o.hints.map((h) => ({
      id: id + "-" + o.id + "-hint-" + h.level,
      caseId: id,
      objectiveId: id + "-" + o.id,
      level: h.level as HintLevel,
      revealOrder: h.level,
      title: h.title,
      content: h.content,
    })),
  );
  return { caseFile, objectives, hints };
}

// Only validated identifiers and enumerated types enter SQL. Values are quoted
// as literals, including embedded apostrophes.
export function datasetStatements(tables: DatasetTable[]): string[] {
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
  return tables.flatMap((t) => {
    const columns = t.columns
      .map((c) => {
        if (!types.includes(c.type)) throw new Error("Invalid type");
        return name(c.name) + " " + c.type;
      })
      .join(", ");
    return [
      "CREATE TABLE " + name(t.name) + " (" + columns + ")",
      ...t.rows.map(
        (row) =>
          "INSERT INTO " +
          name(t.name) +
          " VALUES (" +
          row.map(literal).join(",") +
          ")",
      ),
    ];
  });
}

export type ColumnType =
  "INTEGER" | "DOUBLE" | "VARCHAR" | "BOOLEAN" | "TIMESTAMP";
export type SeedCell = string | number | boolean | null;
export interface DatasetTable {
  name: string;
  columns: { name: string; type: ColumnType }[];
  rows: SeedCell[][];
  references: { column: string; table: string; target: string }[];
}
export interface ManagedObjective {
  id: string;
  title: string;
  description: string;
  instructions: string;
  requires: string[];
  expected: {
    columns: {
      name: string;
      kind: "text" | "number" | "boolean" | "timestamp";
    }[];
    rows: SeedCell[][];
  };
  hints: { level: number; title: string; content: string }[];
}
export interface CaseDocument {
  title: string;
  description: string;
  briefing: string;
  victim: { name: string; occupation: string; cause: string };
  incident: { location: string; date: string };
  difficulty: "Beginner" | "Intermediate" | "Advanced" | "Expert";
  minutes: number;
  cover: string;
  tables: DatasetTable[];
  objectives: ManagedObjective[];
}

// Player-facing data deliberately has no answer specifications or hint copy.
export type PublicManagedObjective = Omit<
  ManagedObjective,
  "expected" | "hints"
> & {
  hints: { level: number }[];
};
export type PublicCaseDocument = Omit<CaseDocument, "objectives"> & {
  objectives: PublicManagedObjective[];
};
export function emptyDocument(): CaseDocument {
  return {
    title: "",
    description: "",
    briefing: "",
    victim: { name: "", occupation: "", cause: "" },
    incident: { location: "", date: "" },
    difficulty: "Beginner",
    minutes: 25,
    cover: "",
    tables: [],
    objectives: [],
  };
}
const identifier = /^[a-z][a-z0-9_]{0,47}$/;
const types = new Set(["INTEGER", "DOUBLE", "VARCHAR", "BOOLEAN", "TIMESTAMP"]);
export function validateDocument(value: unknown): string[] {
  try {
    return validateCaseDocument(value);
  } catch {
    return [
      "Malformed case document. Check the dataset and objective structure.",
    ];
  }
}

function validateCaseDocument(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== "object")
    return ["Document must be an object."];
  const d = value as CaseDocument;
  const nonempty = (s: unknown) =>
    typeof s === "string" && s.trim().length > 0 && s.length <= 10000;
  if (
    ![
      d.title,
      d.description,
      d.briefing,
      d.victim?.name,
      d.victim?.occupation,
      d.victim?.cause,
      d.incident?.location,
      d.incident?.date,
    ].every(nonempty)
  )
    errors.push("Complete all case, victim and incident fields.");
  if (
    !["Beginner", "Intermediate", "Advanced", "Expert"].includes(
      d.difficulty,
    ) ||
    !Number.isInteger(d.minutes) ||
    d.minutes < 1 ||
    d.minutes > 1440
  )
    errors.push(
      "Choose a difficulty and a duration between 1 and 1440 minutes.",
    );
  if (
    typeof d.cover !== "string" ||
    (d.cover && !/^\/images\/[a-zA-Z0-9_./-]+$/.test(d.cover)) ||
    d.cover?.includes("..")
  )
    errors.push("Cover must be empty or a local /images/ path.");
  errors.push(...validateDataset(d.tables));
  if (
    !Array.isArray(d.objectives) ||
    !d.objectives.length ||
    d.objectives.length > 30
  )
    errors.push("Add 1–30 objectives.");
  const seen = new Set<string>();
  for (const o of Array.isArray(d.objectives) ? d.objectives : []) {
    if (!o || !identifier.test(o.id) || seen.has(o.id)) {
      errors.push("Objective IDs must be unique identifiers.");
      continue;
    }
    if (![o.title, o.description, o.instructions].every(nonempty))
      errors.push("Complete objective " + o.id);
    if (!Array.isArray(o.requires) || o.requires.some((id) => !seen.has(id)))
      errors.push("Dependencies must refer to earlier objectives in " + o.id);
    if (
      !o.expected ||
      !Array.isArray(o.expected.columns) ||
      !o.expected.columns.length ||
      o.expected.columns.some(
        (c) =>
          !c ||
          !identifier.test(c.name) ||
          !["text", "number", "boolean", "timestamp"].includes(c.kind),
      ) ||
      new Set(o.expected.columns.map((c) => c?.name)).size !==
        o.expected.columns.length ||
      !Array.isArray(o.expected.rows) ||
      !o.expected.rows.length ||
      o.expected.rows.length > 500 ||
      o.expected.rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== o.expected.columns.length ||
          row.some(
            (v) =>
              v !== null && !["string", "number", "boolean"].includes(typeof v),
          ),
      )
    )
      errors.push("Invalid expected result in " + o.id);
    if (
      !Array.isArray(o.hints) ||
      o.hints.length !== 3 ||
      o.hints.some(
        (h, i) =>
          !h || h.level !== i + 1 || !nonempty(h.title) || !nonempty(h.content),
      )
    )
      errors.push("Provide hints in levels 1, 2, 3 for " + o.id);
    seen.add(o.id);
  }
  return [...new Set(errors)].slice(0, 30);
}

export function validateDataset(tablesInput: DatasetTable[]): string[] {
  const errors: string[] = [];
  const d = { tables: tablesInput };
  if (!Array.isArray(d.tables) || !d.tables.length || d.tables.length > 30)
    errors.push("Add 1–30 dataset tables.");
  const tables = Array.isArray(d.tables) ? d.tables : [];
  const names = new Set<string>();
  for (const t of tables) {
    if (!t || !identifier.test(t.name) || names.has(t.name)) {
      errors.push("Table names must be unique lowercase identifiers.");
      continue;
    }
    names.add(t.name);
    if (
      !Array.isArray(t.columns) ||
      !t.columns.length ||
      t.columns.length > 50
    ) {
      errors.push("Invalid columns in " + t.name);
      continue;
    }
    const cols = new Set<string>();
    for (const c of t.columns) {
      if (
        !c ||
        !identifier.test(c.name) ||
        cols.has(c.name) ||
        !types.has(c.type)
      )
        errors.push("Invalid or duplicate column in " + t.name);
      if (c) cols.add(c.name);
    }
    if (!Array.isArray(t.rows) || t.rows.length > 5000)
      errors.push("Invalid seed rows in " + t.name);
    else
      for (const row of t.rows) {
        if (
          !Array.isArray(row) ||
          row.length !== t.columns.length ||
          row.some((v, i) => {
            if (v === null) return false;
            const type = t.columns[i]?.type;
            return type === "INTEGER"
              ? !Number.isSafeInteger(v) ||
                  Number(v) < -2147483648 ||
                  Number(v) > 2147483647
              : type === "DOUBLE"
                ? typeof v !== "number" || !Number.isFinite(v)
                : type === "BOOLEAN"
                  ? typeof v !== "boolean"
                  : type === "TIMESTAMP"
                    ? typeof v !== "string" ||
                      !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(v) ||
                      !Number.isFinite(Date.parse(v.replace(" ", "T") + "Z"))
                    : typeof v !== "string" || v.length > 10000;
          })
        )
          errors.push("Seed values do not match columns in " + t.name);
      }
  }
  for (const t of tables) {
    if (!t || !Array.isArray(t.references)) {
      errors.push("Provide references array for each table.");
      continue;
    }
    for (const r of t.references) {
      const target = tables.find((x) => x?.name === r?.table);
      const sourceCol =
        Array.isArray(t.columns) &&
        t.columns.find((c) => c?.name === r?.column);
      const targetCol =
        Array.isArray(target?.columns) &&
        target.columns.find((c) => c?.name === r?.target);
      if (!sourceCol || !targetCol || sourceCol.type !== targetCol.type)
        errors.push("Invalid relationship in " + t.name);
      else {
        const si = t.columns.indexOf(sourceCol),
          ti = target!.columns.indexOf(targetCol);
        if (
          Array.isArray(t.rows) &&
          Array.isArray(target!.rows) &&
          t.rows.some(
            (row) =>
              Array.isArray(row) &&
              row[si] !== null &&
              !target!.rows.some(
                (other) => Array.isArray(other) && other[ti] === row[si],
              ),
          )
        )
          errors.push("Relationship contains missing values in " + t.name);
      }
    }
  }
  return errors;
}

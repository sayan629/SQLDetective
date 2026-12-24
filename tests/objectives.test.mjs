import test from "node:test";
import assert from "node:assert/strict";
import {
  createProgress,
  getObjectiveStatus,
  isCaseSolved,
  submitObjectiveResult,
  validateQueryResult,
} from "../src/lib/objectives/validation.ts";

const column = (name, type) => ({ name, type });
const result = (columns, rows, truncated = false) => ({
  columns,
  rows,
  truncated,
  rowLimit: 500,
});
const pair = {
  columns: [
    { name: "name", kind: "text" },
    { name: "visits", kind: "number" },
  ],
  rows: [
    ["Iris", 2],
    ["Owen", 1],
  ],
};
const matching = result(
  [column("name", "Utf8"), column("visits", "Int64")],
  [
    ["Owen", 1],
    ["Iris", 2],
  ],
);
const objective = (
  id,
  expected,
  requiresObjectiveIds = [],
  requiredEvidence = [],
  unlocksEvidence = [],
) => ({
  id,
  caseId: "case",
  title: id,
  description: id,
  difficulty: "Beginner",
  instructions: id,
  requiredEvidence,
  unlocksEvidence,
  requiresObjectiveIds,
  mandatory: true,
  expected,
});

test("accepts equivalent unordered results and different column order", () => {
  assert.equal(validateQueryResult(pair, matching), "correct");
  assert.equal(
    validateQueryResult(
      pair,
      result(
        [column("visits", "Int32"), column("name", "String")],
        [
          [1, "Owen"],
          [2, "Iris"],
        ],
      ),
    ),
    "correct",
  );
});
test("rejects incorrect types, extra rows, and truncated results", () => {
  assert.equal(
    validateQueryResult(
      pair,
      result(
        [column("name", "Utf8"), column("visits", "Utf8")],
        [
          ["Iris", "2"],
          ["Owen", "1"],
        ],
      ),
    ),
    "incorrect",
  );
  assert.equal(
    validateQueryResult(
      pair,
      result(matching.columns, [
        ["Iris", 3],
        ["Owen", 1],
      ]),
    ),
    "incorrect",
  );
  assert.equal(
    validateQueryResult(
      pair,
      result(matching.columns, [
        ["Iris", 2],
        ["Owen", 1],
        ["Other", 1],
      ]),
    ),
    "incorrect",
  );
  assert.equal(
    validateQueryResult(pair, result(matching.columns, matching.rows, true)),
    "incorrect",
  );
});
test("preserves duplicate row counts and identifies incomplete evidence", () => {
  const duplicates = {
    columns: [{ name: "name", kind: "text" }],
    rows: [["Iris"], ["Iris"]],
  };
  const columns = [column("name", "Utf8")];
  assert.equal(
    validateQueryResult(duplicates, result(columns, [["Iris"], ["Iris"]])),
    "correct",
  );
  assert.equal(
    validateQueryResult(duplicates, result(columns, [["Iris"]])),
    "incomplete",
  );
  assert.equal(
    validateQueryResult(pair, result(matching.columns, [["Iris", 2]])),
    "incomplete",
  );
  assert.equal(
    validateQueryResult(pair, result(matching.columns, [])),
    "empty",
  );
});
test("supports empty expected results, nulls, numeric values, and aliases", () => {
  assert.equal(
    validateQueryResult(
      { columns: [pair.columns[0]], rows: [] },
      result([column("name", "Utf8")], []),
    ),
    "correct",
  );
  const nullable = {
    columns: [
      { name: "count", aliases: ["total"], kind: "number" },
      { name: "note", kind: "text" },
    ],
    rows: [
      [0, null],
      [1.5, "known"],
    ],
  };
  assert.equal(
    validateQueryResult(
      nullable,
      result(
        [column("total", "Decimal"), column("note", "Utf8")],
        [
          [1.5, "known"],
          [0, null],
        ],
      ),
    ),
    "correct",
  );
  assert.equal(
    validateQueryResult(
      nullable,
      result(
        [column("total", "Decimal"), column("note", "Utf8")],
        [
          [1.5, "known"],
          [0, "NULL"],
        ],
      ),
    ),
    "incorrect",
  );
});
test("respects ordering when required", () => {
  assert.equal(
    validateQueryResult({ ...pair, ordered: true }, matching),
    "incorrect",
  );
  assert.equal(
    validateQueryResult(
      { ...pair, ordered: true },
      result(matching.columns, [
        ["Iris", 2],
        ["Owen", 1],
      ]),
    ),
    "correct",
  );
});
test("unlocks evidence and objectives, solves only after all mandatory steps, ignores repeat submissions", () => {
  const first = objective("first", pair, [], [], ["office-log"]);
  const second = objective(
    "second",
    { columns: [{ name: "name", kind: "text" }], rows: [["Iris"]] },
    ["first"],
    ["office-log"],
    ["statement"],
  );
  const all = [first, second];
  const initial = createProgress("case");
  assert.equal(getObjectiveStatus(second, initial), "locked");
  assert.equal(
    submitObjectiveResult(
      second,
      all,
      initial,
      result([column("name", "Utf8")], [["Iris"]]),
    ).outcome,
    "locked",
  );
  const wrong = submitObjectiveResult(
    first,
    all,
    initial,
    result(matching.columns, []),
  );
  assert.equal(wrong.outcome, "empty");
  assert.deepEqual(wrong.progress, initial);
  const stepOne = submitObjectiveResult(first, all, initial, matching);
  assert.equal(stepOne.outcome, "correct");
  assert.equal(getObjectiveStatus(second, stepOne.progress), "available");
  assert.deepEqual(stepOne.progress.discoveredEvidenceIds, ["office-log"]);
  assert.equal(isCaseSolved(all, stepOne.progress), false);
  const repeated = submitObjectiveResult(
    first,
    all,
    stepOne.progress,
    matching,
  );
  assert.equal(repeated.outcome, "already-completed");
  assert.equal(repeated.progress, stepOne.progress);
  const solved = submitObjectiveResult(
    second,
    all,
    stepOne.progress,
    result([column("name", "Utf8")], [["Iris"]]),
  );
  assert.equal(solved.outcome, "case-solved");
  assert.equal(isCaseSolved(all, solved.progress), true);
  assert.deepEqual(solved.progress.discoveredEvidenceIds, [
    "office-log",
    "statement",
  ]);
});

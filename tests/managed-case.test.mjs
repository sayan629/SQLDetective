import assert from "node:assert/strict";
import test from "node:test";
import { validateDocument, emptyDocument } from "../src/lib/managed-case.ts";
import {
  datasetStatements,
  managedRuntime,
} from "../src/lib/managed-runtime.ts";

function fixture() {
  return {
    ...emptyDocument(),
    title: "Test",
    description: "Test",
    briefing: "Briefing",
    victim: { name: "Victim", occupation: "Clerk", cause: "Unknown" },
    incident: { location: "Office", date: "2026-01-01" },
    tables: [
      {
        name: "suspects",
        columns: [{ name: "name", type: "VARCHAR" }],
        rows: [["O'Brien"]],
        references: [],
      },
    ],
    objectives: [
      {
        id: "identify",
        title: "Identify",
        description: "Find name",
        instructions: "Select name",
        requires: [],
        expected: {
          columns: [{ name: "name", kind: "text" }],
          rows: [["O'Brien"]],
        },
        hints: [1, 2, 3].map((level) => ({
          level,
          title: "Hint",
          content: "Inspect the table",
        })),
      },
    ],
  };
}
test("valid structured cases map to existing gameplay contracts", () => {
  const doc = fixture();
  assert.deepEqual(validateDocument(doc), []);
  const runtime = managedRuntime("managed-test", doc);
  assert.equal(runtime.objectives[0].id, "managed-test-identify");
  assert.equal(runtime.hints.length, 3);
  assert.match(datasetStatements(doc.tables)[1], /O''Brien/);
});
test("rejects unsafe identifiers, invalid seed types and missing relationships", () => {
  const doc = fixture();
  doc.tables[0].name = "x;drop";
  assert.ok(validateDocument(doc).length);
  assert.throws(() => datasetStatements(doc.tables));
  const other = fixture();
  other.tables[0].columns[0].type = "INTEGER";
  assert.ok(validateDocument(other).length);
  other.tables[0].references = [
    { column: "name", table: "missing", target: "id" },
  ];
  assert.ok(validateDocument(other).length);
});
test("rejects cycles, invalid expected shapes and skipped hints", () => {
  const doc = fixture();
  doc.objectives[0].requires = ["identify"];
  doc.objectives[0].hints[0].level = 2;
  doc.objectives[0].expected.rows = [[]];
  assert.ok(validateDocument(doc).length >= 3);
  assert.ok(validateDocument(null).length);
});

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { openTestDuckDB } from "./helpers/duckdb-node-worker.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = specifier.startsWith("@/")
      ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url)
      : specifier.startsWith(".") && context.parentURL?.startsWith("file:")
        ? new URL(`${specifier}.ts`, context.parentURL)
        : null;
    if (url) {
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
      const index = new URL(url.href.replace(/\.ts$/, "/index.ts"));
      if (existsSync(fileURLToPath(index)))
        return { url: index.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { datasetBatches, datasetStatements } =
  await import("../src/lib/managed-runtime.ts");
const { formatQueryResult, displayQueryResult } =
  await import("../src/lib/sql/results.ts");
const { BrowserSqlEngine } = await import("../src/lib/sql/engine.ts");
const { readInvestigationSchema } = await import("../src/lib/sql/schema.ts");
const { validateQueryResult } =
  await import("../src/lib/objectives/validation.ts");

function table(rows, names = ["value"]) {
  return {
    numRows: rows.length,
    schema: { fields: names.map((name) => ({ name, type: "Utf8" })) },
    getChildAt: (col) => ({ get: (row) => rows[row][col] }),
  };
}
const dataset = (count) => [
  {
    name: "records",
    columns: [
      { name: "id", type: "INTEGER" },
      { name: "label", type: "VARCHAR" },
      { name: "active", type: "BOOLEAN" },
      { name: "score", type: "DOUBLE" },
    ],
    references: [],
    rows: Array.from({ length: count }, (_, i) => [
      i % 3,
      i % 2 ? "O'Brien 雪" : null,
      i % 2 === 0,
      i % 3 ? 2.5 : null,
    ]),
  },
];

test("batch boundaries, escaping, duplicates and bounded statements", () => {
  const input = [
    ...dataset(5),
    {
      name: "empty",
      columns: [{ name: "id", type: "INTEGER" }],
      rows: [],
      references: [],
    },
  ];
  const statements = [
    ...datasetBatches(input, {
      rows: 2,
      targetBytes: 100,
      maxStatementBytes: 1000,
    }),
  ];
  assert.equal(statements.length, 5);
  assert.match(statements[1], /O''Brien 雪/);
  assert.match(statements[1], /NULL/);
  assert.equal(datasetStatements(dataset(5)).length, 6);
  assert.throws(() => [
    ...datasetBatches(input, {
      rows: 0,
      targetBytes: 100,
      maxStatementBytes: 1000,
    }),
  ]);
  assert.throws(
    () => [
      ...datasetBatches(dataset(1), {
        rows: 2,
        targetBytes: 1,
        maxStatementBytes: 10,
      }),
    ],
    /exceeds/,
  );
  assert.throws(
    () => [...datasetBatches([{ ...input[0], name: 'x";DROP' }])],
    /identifier/,
  );
});

test("real DuckDB preserves typed values, duplicates, order and isolated databases", async () => {
  const first = await openTestDuckDB();
  let second;
  try {
    for (const statement of datasetBatches(dataset(5000)))
      await first.connection.query(statement);
    const result = formatQueryResult(
      await first.connection.query(
        "SELECT * FROM records ORDER BY rowid LIMIT 500",
      ),
    );
    assert.equal(result.rows.length, 500);
    assert.deepEqual(result.rows[0], [0, null, true, null]);
    assert.deepEqual(result.rows[1], [1, "O'Brien 雪", false, 2.5]);
    const count = await first.connection.query("SELECT count(*) FROM records");
    assert.equal(Number(count.getChildAt(0).get(0)), 5000);
    second = await openTestDuckDB();
    await assert.rejects(second.connection.query("SELECT * FROM records"));
  } finally {
    if (second) await second.close();
    await first.close();
  }
});

test("a failed seed abandons the partial database", async () => {
  let terminated = 0;
  const handle = {
    connection: {
      async query(sql) {
        if (sql.startsWith("INSERT")) throw new Error("seed failed");
      },
    },
  };
  const engine = new BrowserSqlEngine({
    dependencies: {
      open: async () => handle,
      close: async () => {},
      terminate: () => {
        terminated++;
      },
    },
  });
  await assert.rejects(
    engine.loadInvestigation("fixture", { tables: dataset(2) }),
    /seed failed/,
  );
  assert.equal(terminated, 1);
  assert.equal(engine.activeInvestigation, null);
  await engine.dispose();
});

test("maximum schema is retrieved independently of the player row cap", async () => {
  const db = await openTestDuckDB();
  const engine = new BrowserSqlEngine({
    dependencies: {
      open: async () => ({ connection: db.connection }),
      close: async () => {},
      terminate: () => {},
    },
  });
  try {
    const tables = Array.from({ length: 30 }, (_, t) => ({
      name: `table_${t}`,
      columns: Array.from({ length: 50 }, (_, c) => ({
        name: `col_${c}`,
        type: "INTEGER",
      })),
      rows: [],
      references: [],
    }));
    await engine.loadInvestigation("max-schema", { tables });
    const schema = await readInvestigationSchema(engine);
    assert.equal(schema.length, 30);
    assert.equal(
      schema.reduce((n, t) => n + t.columns.length, 0),
      1500,
    );
    assert.ok(
      schema
        .find((t) => t.name === "table_29")
        .columns.some((c) => c.name === "col_49"),
    );
  } finally {
    await engine.dispose();
    await db.close();
  }
});

test("empty, row cap and wide results report limits", () => {
  assert.deepEqual(formatQueryResult(table([])).rows, []);
  const capped = formatQueryResult(
    table(Array.from({ length: 501 }, (_, i) => [i])),
  );
  assert.equal(capped.rows.length, 500);
  assert.equal(capped.truncated, true);
  const wide = formatQueryResult(
    table(
      [Array(257).fill(1)],
      Array.from({ length: 257 }, (_, i) => `c${i}`),
    ),
  );
  assert.equal(wide.columns.length, 256);
  assert.ok(wide.limitsReached.includes("columns"));
});

test("large cells, binary, cell counts and bytes are bounded and cannot validate", () => {
  const large = formatQueryResult(
    table([["x".repeat(70000)], [new Uint8Array(1000000)]]),
  );
  assert.ok(large.limitsReached.includes("cell-size"));
  assert.equal(large.truncated, true);
  assert.equal(large.rows[1][0], "[cell exceeds limit]");
  const limits = {
    rows: 500,
    columns: 5,
    cells: 2,
    cellBytes: 100,
    bytes: 1000,
  };
  assert.ok(
    formatQueryResult(
      table([["a"], ["b"], ["c"]]),
      500,
      limits,
    ).limitsReached.includes("cells"),
  );
  const bytes = formatQueryResult(
    table([["a".repeat(30)], ["b".repeat(30)]]),
    500,
    { ...limits, bytes: 60 },
  );
  assert.ok(bytes.limitsReached.includes("bytes"));
  const spec = {
    columns: [{ name: "value", kind: "text" }],
    rows: [["[cell exceeds limit]"]],
  };
  assert.equal(validateQueryResult(spec, large), "incorrect");
});

test("display projection preserves complete validation values and typed conversions", () => {
  const long = "a".repeat(2000);
  const result = formatQueryResult(
    table(
      [
        [
          long,
          null,
          42,
          true,
          9007199254740993n,
          new Date("2026-01-01T00:00:00Z"),
          new Uint8Array([0, 255]),
        ],
      ],
      ["value", "null", "n", "b", "big", "date", "bin"],
    ),
  );
  assert.deepEqual(result.rows[0], [
    long,
    null,
    42,
    true,
    "9007199254740993",
    "2026-01-01T00:00:00.000Z",
    "00ff",
  ]);
  const preview = displayQueryResult(result);
  assert.equal(preview.shortened, true);
  assert.notEqual(preview.rows[0][0], long);
  assert.equal(
    validateQueryResult(
      { columns: [{ name: "value", kind: "text" }], rows: [[long]] },
      {
        ...result,
        columns: result.columns.slice(0, 1),
        rows: result.rows.map((row) => row.slice(0, 1)),
      },
    ),
    "correct",
  );
});

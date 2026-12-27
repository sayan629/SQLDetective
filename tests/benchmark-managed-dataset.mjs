import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import {
  datasetBatches,
  datasetStatements,
} from "../src/lib/managed-runtime.ts";
import { openTestDuckDB } from "./helpers/duckdb-node-worker.mjs";

const mode = process.argv[2];
if (!mode) {
  // Separate processes make maxRSS comparable for each run.
  for (const rows of [20, 5000]) {
    for (const strategy of ["before", "after"]) {
      const child = spawnSync(
        process.execPath,
        [
          "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
          import.meta.filename,
          strategy,
          String(rows),
        ],
        { encoding: "utf8", timeout: 120000 },
      );
      if (child.status !== 0)
        throw new Error(child.stderr || String(child.error));
      process.stdout.write(child.stdout);
    }
  }
} else {
  const count = Number(process.argv[3]);
  const tables = [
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
        i,
        i % 5 ? `Record ${i}` : "O'Brien",
        i % 2 === 0,
        i % 3 ? i / 2 : null,
      ]),
    },
  ];
  const start = performance.now();
  const db = await openTestDuckDB();
  const opened = performance.now();
  let operations = 0;
  try {
    const statements =
      mode === "before" ? datasetStatements(tables) : datasetBatches(tables);
    for (const statement of statements) {
      await db.connection.query(statement);
      operations++;
    }
    const seeded = performance.now();
    const result = await db.connection.query(
      "SELECT count(*) AS n FROM records",
    );
    if (Number(result.getChildAt(0).get(0)) !== count)
      throw new Error("Row count mismatch");
    console.log(
      JSON.stringify({
        strategy: mode,
        rows: count,
        columns: 4,
        seedWorkerOperations: operations,
        openMs: +(opened - start).toFixed(1),
        seedMs: +(seeded - opened).toFixed(1),
        initializationMs: +(seeded - start).toFixed(1),
        peakRssKiB: process.resourceUsage().maxRSS,
      }),
    );
  } finally {
    await db.close();
  }
}

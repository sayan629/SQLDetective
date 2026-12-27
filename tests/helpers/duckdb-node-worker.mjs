import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const duckdb = require("@duckdb/duckdb-wasm");
const dist = dirname(require.resolve("@duckdb/duckdb-wasm"));

// Adapt the installed DuckDB Node worker to the browser Worker API.
class DuckWorker extends EventTarget {
  constructor() {
    super();
    this.worker = new Worker(
      fileURLToPath(new URL("./duckdb-worker-bootstrap.mjs", import.meta.url)),
      {
        workerData: { modulePath: join(dist, "duckdb-node-eh.worker.cjs") },
      },
    );
    this.worker.on("message", (data) =>
      this.dispatchEvent(new MessageEvent("message", { data })),
    );
    this.worker.on("error", (error) =>
      this.dispatchEvent(
        new ErrorEvent("error", { error, message: error.message }),
      ),
    );
    this.worker.on("close", () => this.dispatchEvent(new Event("close")));
  }
  postMessage(message, transfer) {
    this.worker.postMessage(message, transfer);
  }
  terminate() {
    return this.worker.terminate();
  }
}

export async function openTestDuckDB() {
  const worker = new DuckWorker();
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await db.instantiate(join(dist, "duckdb-eh.wasm"));
    await db.open({ path: ":memory:" });
    const connection = await db.connect();
    return {
      connection,
      async close() {
        try {
          await connection.close();
        } finally {
          await db.terminate();
        }
      },
    };
  } catch (error) {
    await worker.terminate();
    throw error;
  }
}

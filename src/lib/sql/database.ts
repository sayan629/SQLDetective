import * as duckdb from "@duckdb/duckdb-wasm";

export interface DatabaseHandle {
  db: duckdb.AsyncDuckDB;
  connection: duckdb.AsyncDuckDBConnection;
  worker: Worker;
}

// The single-threaded EH bundle works without cross-origin isolation in modern browsers.
// Both files are copied from the pinned package into public/duckdb.
export async function createDatabase(): Promise<DatabaseHandle> {
  if (typeof Worker === "undefined")
    throw new Error("DuckDB requires a browser with Web Worker support.");
  const worker = new Worker("/duckdb/duckdb-browser-eh.worker.js");
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await db.instantiate("/duckdb/duckdb-eh.wasm");
    await db.open({ path: ":memory:" });
    const connection = await db.connect();
    await connection.query("SET memory_limit='256MB'");
    await connection.query("SET enable_external_access=false");
    return { db, connection, worker };
  } catch (error) {
    await db.terminate().catch(() => undefined);
    worker.terminate();
    throw error;
  }
}

export async function closeDatabase(
  handle: DatabaseHandle | null,
): Promise<void> {
  if (!handle) return;
  async function settleWithin(work: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        work,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1200);
        }),
      ]);
    } catch {
      // Terminating the worker below is the final cleanup path.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  try {
    await settleWithin(handle.connection.close());
  } finally {
    try {
      await settleWithin(handle.db.terminate());
    } finally {
      handle.worker.terminate();
    }
  }
}

import * as duckdb from "@duckdb/duckdb-wasm";
import { assertNotAborted, withAbort } from "./lifecycle";

export interface DatabaseHandle {
  db: duckdb.AsyncDuckDB;
  connection: duckdb.AsyncDuckDBConnection;
  worker: Worker;
}

const terminatedWorkers = new WeakSet<Worker>();
export const SQL_WORKER_CLOSE_GRACE_MS = 1200;

// The single-threaded EH bundle works without cross-origin isolation in modern browsers.
// Both files are copied from the pinned package into public/duckdb.
export async function createDatabase(
  signal: AbortSignal,
): Promise<DatabaseHandle> {
  assertNotAborted(signal);
  if (typeof Worker === "undefined")
    throw new Error("DuckDB requires a browser with Web Worker support.");
  const worker = new Worker("/duckdb/duckdb-browser-eh.worker.js");
  let db: duckdb.AsyncDuckDB;
  try {
    db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  } catch (error) {
    worker.terminate();
    throw error;
  }
  const terminate = () => forceTerminateDatabase({ db, worker });
  signal.addEventListener("abort", terminate, { once: true });
  try {
    const initialize = async () => {
      await db.instantiate("/duckdb/duckdb-eh.wasm");
      assertNotAborted(signal);
      await db.open({ path: ":memory:" });
      assertNotAborted(signal);
      const connection = await db.connect();
      assertNotAborted(signal);
      await connection.query("SET memory_limit='256MB'");
      assertNotAborted(signal);
      await connection.query("SET enable_external_access=false");
      assertNotAborted(signal);
      return { db, connection, worker };
    };
    return await withAbort(initialize(), signal);
  } catch (error) {
    terminate();
    throw error;
  } finally {
    signal.removeEventListener("abort", terminate);
  }
}

// Termination is synchronous at the Worker boundary. DuckDB's pending
// promises are separately rejected by the engine's abort signal.
export function forceTerminateDatabase(
  handle: Pick<DatabaseHandle, "db" | "worker">,
): void {
  if (terminatedWorkers.has(handle.worker)) return;
  terminatedWorkers.add(handle.worker);
  handle.worker.terminate();
  void handle.db.terminate().catch(() => undefined);
}

export async function closeDatabase(
  handle: DatabaseHandle | null,
  graceMs = SQL_WORKER_CLOSE_GRACE_MS,
): Promise<void> {
  if (!handle) return;
  const timeout =
    Number.isFinite(graceMs) && graceMs > 0 && graceMs <= 2_147_483_647
      ? graceMs
      : SQL_WORKER_CLOSE_GRACE_MS;
  async function settleWithin(work: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        work,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeout);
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

import {
  createDatabase,
  closeDatabase,
  forceTerminateDatabase,
  type DatabaseHandle,
} from "@/lib/sql/database";
import { seedInvestigation, hasInvestigationDataset } from "@/lib/sql/datasets";
import { datasetBatches } from "@/lib/managed-runtime";
import { validateDataset, type PublicCaseDocument } from "@/lib/managed-case";
import { formatQueryResult, RESULT_ROW_LIMIT } from "@/lib/sql/results";
import {
  abortReason,
  assertNotAborted,
  SqlWorkerError,
  withAbort,
} from "@/lib/sql/lifecycle";
import type {
  InvestigationId,
  QueryResult,
  SqlEngine,
  SqlEngineStatus,
} from "@/types/sql-engine";

export class QueryExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QueryExecutionError";
  }
}

export const SQL_WORKER_DEADLINES = {
  initializationMs: 60_000,
  queryMs: 30_000,
} as const;

interface WorkerDependencies {
  open: typeof createDatabase;
  close: typeof closeDatabase;
  terminate: typeof forceTerminateDatabase;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
}

export interface SqlEngineOptions {
  initializationMs?: number;
  queryMs?: number;
  dependencies?: Partial<WorkerDependencies>;
}

export class BrowserSqlEngine implements SqlEngine {
  status: SqlEngineStatus = "idle";
  activeInvestigation: InvestigationId | null = null;
  lastError: string | null = null;
  private handle: DatabaseHandle | null = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly lifetime = new AbortController();
  private readonly dependencies: WorkerDependencies;
  private readonly initializationMs: number;
  private readonly queryMs: number;
  private disposed = false;
  private running = false;
  private disposal: Promise<void> | null = null;

  constructor(options: SqlEngineOptions = {}) {
    this.initializationMs =
      options.initializationMs ?? SQL_WORKER_DEADLINES.initializationMs;
    this.queryMs = options.queryMs ?? SQL_WORKER_DEADLINES.queryMs;
    for (const ms of [this.initializationMs, this.queryMs]) {
      if (!Number.isFinite(ms) || ms <= 0 || ms > 2_147_483_647)
        throw new RangeError(
          "SQL worker deadlines must be positive timer durations.",
        );
    }
    this.dependencies = {
      open: createDatabase,
      close: closeDatabase,
      terminate: forceTerminateDatabase,
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (timer) =>
        clearTimeout(timer as ReturnType<typeof setTimeout>),
      ...options.dependencies,
    };
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const signal = this.lifetime.signal;
    const task = withAbort(
      this.queue.then(async () => {
        assertNotAborted(signal);
        this.running = true;
        try {
          return await withAbort(work(), signal);
        } finally {
          this.running = false;
        }
      }),
      signal,
    );
    this.queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private abandon(error: Error, cancel = false): void {
    if (this.lifetime.signal.aborted) return;
    const current = this.handle;
    this.handle = null;
    this.activeInvestigation = null;
    this.status = "error";
    this.lastError = error.message;
    this.lifetime.abort(error);
    if (current) {
      if (cancel) {
        // cancelSent targets pending queries; query() uses runQuery in 1.32.0.
        // A busy worker may not process this message, so never await it.
        try {
          void current.connection.cancelSent().catch(() => undefined);
        } catch {
          /* best effort */
        }
      }
      this.dependencies.terminate(current);
    }
  }

  private async deadline<T>(
    work: () => Promise<T>,
    ms: number,
    kind: "initialization_timeout" | "query_timeout",
  ): Promise<T> {
    const timer = this.dependencies.setTimer(() => {
      const message =
        kind === "query_timeout"
          ? "SQL execution timed out. Reopen the case database to continue."
          : "Case database initialization timed out. Please retry.";
      this.abandon(new SqlWorkerError(kind, message), kind === "query_timeout");
    }, ms);
    try {
      return await withAbort(work(), this.lifetime.signal);
    } finally {
      this.dependencies.clearTimer(timer);
    }
  }

  private async open(): Promise<DatabaseHandle> {
    const signal = this.lifetime.signal;
    const next = await this.dependencies.open(signal);
    if (signal.aborted) {
      this.dependencies.terminate(next);
      throw abortReason(signal);
    }
    this.handle = next;
    return next;
  }

  initialize(): Promise<void> {
    return this.serial(async () => {
      if (this.handle) return;
      this.status = "initializing";
      try {
        await this.deadline(
          async () => {
            await this.open();
          },
          this.initializationMs,
          "initialization_timeout",
        );
        assertNotAborted(this.lifetime.signal);
        this.status = "ready";
        this.lastError = null;
      } catch (error) {
        if (!this.lifetime.signal.aborted) this.abandon(asError(error));
        throw error;
      }
    });
  }

  loadInvestigation(
    id: InvestigationId,
    document?: PublicCaseDocument,
  ): Promise<void> {
    return this.serial(async () => {
      if (document && validateDataset(document.tables).length)
        throw new Error("Invalid managed dataset.");
      if (!document && !hasInvestigationDataset(id))
        throw new Error(`No SQL dataset is available for ${id}.`);
      if (this.activeInvestigation === id && this.handle) return;
      this.status = "loading";
      this.activeInvestigation = null;
      try {
        await this.deadline(
          async () => {
            const previous = this.handle;
            await this.dependencies.close(previous);
            assertNotAborted(this.lifetime.signal);
            this.handle = null;
            const next = await this.open();
            if (document) {
              for (const statement of datasetBatches(document.tables)) {
                assertNotAborted(this.lifetime.signal);
                await next.connection.query(statement);
              }
            } else
              await seedInvestigation(
                next.connection,
                id,
                this.lifetime.signal,
              );
            assertNotAborted(this.lifetime.signal);
          },
          this.initializationMs,
          "initialization_timeout",
        );
        assertNotAborted(this.lifetime.signal);
        this.activeInvestigation = id;
        this.lastError = null;
        this.status = "ready";
      } catch (error) {
        if (!this.lifetime.signal.aborted) this.abandon(asError(error));
        throw error;
      }
    });
  }

  // Fixed internal metadata query, independent of the player result cap.
  readSchemaMetadata(): Promise<string[][]> {
    return this.serial(async () => {
      const handle = this.handle;
      if (!handle || !this.activeInvestigation)
        throw new QueryExecutionError(
          "Load an investigation before inspecting its schema.",
        );
      const table = await this.deadline(
        () =>
          handle.connection.query(
            "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position LIMIT 1501",
          ),
        this.queryMs,
        "query_timeout",
      );
      if (table.numRows > 1500)
        throw new Error("Investigation schema exceeds supported limits.");
      return Array.from({ length: table.numRows }, (_, row) =>
        [0, 1, 2].map((column) => String(table.getChildAt(column)?.get(row))),
      );
    });
  }

  execute(query: string): Promise<QueryResult> {
    return this.serial(async () => {
      const handle = this.handle;
      if (!handle || !this.activeInvestigation)
        throw new QueryExecutionError(
          "Load an investigation before running SQL.",
        );
      const statement = query.trim().replace(/;\s*$/, "");
      if (!/^(SELECT|WITH)\b/i.test(statement))
        throw new QueryExecutionError(
          "Only read-only SELECT queries are available.",
        );
      this.status = "executing";
      try {
        const table = await this.deadline(
          () =>
            handle.connection.query(
              `SELECT * FROM (${statement}) AS player_query LIMIT ${RESULT_ROW_LIMIT + 1}`,
            ),
          this.queryMs,
          "query_timeout",
        );
        assertNotAborted(this.lifetime.signal);
        this.lastError = null;
        this.status = "ready";
        return formatQueryResult(table);
      } catch (error) {
        if (this.lifetime.signal.aborted)
          throw abortReason(this.lifetime.signal);
        this.status = "ready";
        this.lastError = asError(error).message;
        throw new QueryExecutionError(this.lastError);
      }
    });
  }

  dispose(): Promise<void> {
    if (this.disposal) return this.disposal;
    if (this.disposed) return Promise.resolve();
    this.disposed = true;
    this.status = "disposed";
    this.activeInvestigation = null;
    const current = this.handle;
    this.handle = null;
    this.lifetime.abort(
      new SqlWorkerError("disposed", "The SQL engine has been disposed."),
    );
    if (this.running && current) {
      this.dependencies.terminate(current);
      this.disposal = Promise.resolve();
    } else this.disposal = this.dependencies.close(current);
    return this.disposal;
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

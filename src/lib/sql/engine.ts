import {
  createDatabase,
  closeDatabase,
  type DatabaseHandle,
} from "@/lib/sql/database";
import { seedInvestigation, hasInvestigationDataset } from "@/lib/sql/datasets";
import { datasetStatements } from "@/lib/managed-runtime";
import { validateDocument, type CaseDocument } from "@/lib/managed-case";
import { formatQueryResult, RESULT_ROW_LIMIT } from "@/lib/sql/results";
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

export class BrowserSqlEngine implements SqlEngine {
  status: SqlEngineStatus = "idle";
  activeInvestigation: InvestigationId | null = null;
  lastError: string | null = null;
  private handle: DatabaseHandle | null = null;
  private queue: Promise<void> = Promise.resolve();
  private disposed = false;

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const task = this.queue.then(work, work);
    this.queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }
  private checkOpen(): void {
    if (this.disposed) throw new Error("The SQL engine has been disposed.");
  }

  initialize(): Promise<void> {
    this.checkOpen();
    return this.serial(async () => {
      this.checkOpen();
      if (this.handle) return;
      this.status = "initializing";
      try {
        this.handle = await createDatabase();
        this.status = "ready";
        this.lastError = null;
      } catch (error) {
        this.status = "error";
        this.lastError = error instanceof Error ? error.message : String(error);
        throw error;
      }
    });
  }

  loadInvestigation(
    id: InvestigationId,
    document?: CaseDocument,
  ): Promise<void> {
    this.checkOpen();
    if (document && validateDocument(document).length)
      return Promise.reject(new Error("Invalid managed dataset."));
    if (!document && !hasInvestigationDataset(id))
      return Promise.reject(
        new Error(`No SQL dataset is available for ${id}.`),
      );
    return this.serial(async () => {
      this.checkOpen();
      if (this.activeInvestigation === id && this.handle) return;
      this.status = "loading";
      const previous = this.handle;
      this.handle = null;
      this.activeInvestigation = null;
      try {
        await closeDatabase(previous);
        const next = await createDatabase();
        this.handle = next;
        if (document) {
          for (const statement of datasetStatements(document.tables))
            await next.connection.query(statement);
        } else await seedInvestigation(next.connection, id);
        this.activeInvestigation = id;
        this.lastError = null;
        this.status = "ready";
      } catch (error) {
        await closeDatabase(this.handle);
        this.handle = null;
        this.status = "error";
        this.lastError = error instanceof Error ? error.message : String(error);
        throw error;
      }
    });
  }

  execute(query: string): Promise<QueryResult> {
    this.checkOpen();
    return this.serial(async () => {
      this.checkOpen();
      if (!this.handle || !this.activeInvestigation)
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
        const table = await this.handle.connection.query(
          `SELECT * FROM (${statement}) AS player_query LIMIT ${RESULT_ROW_LIMIT + 1}`,
        );
        this.lastError = null;
        this.status = "ready";
        return formatQueryResult(table);
      } catch (error) {
        this.status = "ready";
        this.lastError = error instanceof Error ? error.message : String(error);
        throw new QueryExecutionError(this.lastError);
      }
    });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await this.queue;
    const current = this.handle;
    this.handle = null;
    this.activeInvestigation = null;
    try {
      await closeDatabase(current);
    } finally {
      this.status = "disposed";
    }
  }
}

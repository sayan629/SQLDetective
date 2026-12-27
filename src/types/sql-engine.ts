export type InvestigationId = string;
export type SqlCell = string | number | boolean | null;
export type SqlEngineStatus =
  | "idle"
  | "initializing"
  | "loading"
  | "ready"
  | "executing"
  | "error"
  | "disposed";
export interface QueryColumn {
  name: string;
  type: string;
}
export interface QueryResult {
  columns: readonly QueryColumn[];
  rows: readonly (readonly SqlCell[])[];
  truncated: boolean;
  rowLimit: number;
  /** Safety limits made this a preview. It must never be submitted for validation. */
  limitsReached?: readonly ("columns" | "cells" | "cell-size" | "bytes")[];
}
export interface SqlEngine {
  readonly status: SqlEngineStatus;
  readonly activeInvestigation: InvestigationId | null;
  readonly lastError: string | null;
  initialize(): Promise<void>;
  loadInvestigation(id: InvestigationId): Promise<void>;
  execute(query: string): Promise<QueryResult>;
  dispose(): Promise<void>;
}

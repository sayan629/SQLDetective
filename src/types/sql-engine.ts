// Contracts only. The browser engine is scheduled for Phase 5.
export type InvestigationId = string;

export interface QueryColumn {
  name: string;
  type: string;
}

export interface QueryResult {
  columns: readonly QueryColumn[];
  rows: readonly (readonly unknown[])[];
}

export interface SqlEngine {
  loadInvestigation(id: InvestigationId): Promise<void>;
  execute(query: string): Promise<QueryResult>;
  dispose(): Promise<void>;
}

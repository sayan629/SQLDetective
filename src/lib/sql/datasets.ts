import type { AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import { getInvestigationDataset } from "@/data/investigations";
import { assertNotAborted } from "./lifecycle";

export async function seedInvestigation(
  connection: AsyncDuckDBConnection,
  caseId: string,
  signal?: AbortSignal,
): Promise<void> {
  const dataset = getInvestigationDataset(caseId);
  if (!dataset) throw new Error(`No SQL dataset is available for ${caseId}.`);
  for (const statement of dataset.statements) {
    if (signal) assertNotAborted(signal);
    await connection.query(statement);
  }
}
export function hasInvestigationDataset(caseId: string): boolean {
  return Boolean(getInvestigationDataset(caseId));
}

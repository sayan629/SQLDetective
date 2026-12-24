import { getInvestigationDataset } from "@/data/investigations";
import type { BrowserSqlEngine } from "@/lib/sql/engine";

export interface SchemaTable {
  name: string;
  columns: { name: string; type: string }[];
}
export async function readInvestigationSchema(
  engine: BrowserSqlEngine,
): Promise<SchemaTable[]> {
  const result = await engine.execute(
    "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position",
  );
  const tables = new Map<string, SchemaTable>();
  for (const row of result.rows) {
    const [name, column, type] = row.map(String);
    if (!tables.has(name)) tables.set(name, { name, columns: [] });
    tables.get(name)?.columns.push({ name: column, type });
  }
  return [...tables.values()];
}
export function availableDatasetDescription(
  caseId: string,
): string | undefined {
  return getInvestigationDataset(caseId)?.description;
}

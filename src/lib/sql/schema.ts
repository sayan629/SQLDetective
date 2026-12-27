import { getInvestigationDataset } from "@/data/investigations";
import type { BrowserSqlEngine } from "@/lib/sql/engine";

export interface SchemaTable {
  name: string;
  columns: { name: string; type: string }[];
}
export async function readInvestigationSchema(
  engine: BrowserSqlEngine,
): Promise<SchemaTable[]> {
  const rows = await engine.readSchemaMetadata();
  const tables = new Map<string, SchemaTable>();
  for (const [name, column, type] of rows) {
    if (!tables.has(name)) tables.set(name, { name, columns: [] });
    tables.get(name)?.columns.push({ name: column, type });
    if (tables.size > 30 || (tables.get(name)?.columns.length ?? 0) > 50)
      throw new Error("Investigation schema exceeds supported limits.");
  }
  return [...tables.values()];
}
export function availableDatasetDescription(
  caseId: string,
): string | undefined {
  return getInvestigationDataset(caseId)?.description;
}

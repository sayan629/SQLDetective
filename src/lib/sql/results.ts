import type { AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
type Table = Awaited<ReturnType<AsyncDuckDBConnection["query"]>>;
import type { QueryResult, SqlCell } from "@/types/sql-engine";

export const RESULT_ROW_LIMIT = 500;

function formatCell(value: unknown): SqlCell {
  if (value == null) return null;
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  )
    return value;
  if (typeof value === "bigint")
    return Number.isSafeInteger(Number(value))
      ? Number(value)
      : value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array)
    return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  return String(value);
}

export function formatQueryResult(
  table: Table,
  rowLimit = RESULT_ROW_LIMIT,
): QueryResult {
  const columns = table.schema.fields.map((field) => ({
    name: field.name,
    type: field.type.toString(),
  }));
  const count = Math.min(table.numRows, rowLimit);
  const rows: SqlCell[][] = [];
  for (let row = 0; row < count; row++) {
    rows.push(
      columns.map((_, column) =>
        formatCell(table.getChildAt(column)?.get(row)),
      ),
    );
  }
  return { columns, rows, truncated: table.numRows > rowLimit, rowLimit };
}

import type { AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import type { QueryResult, SqlCell } from "../../types/sql-engine";

type Table = Awaited<ReturnType<AsyncDuckDBConnection["query"]>>;
type LimitReason = NonNullable<QueryResult["limitsReached"]>[number];
export const RESULT_ROW_LIMIT = 500;
export interface ResultLimits {
  rows: number;
  columns: number;
  cells: number;
  cellBytes: number;
  bytes: number;
}
export const RESULT_LIMITS: Readonly<ResultLimits> = {
  rows: RESULT_ROW_LIMIT,
  columns: 256,
  cells: 25_000,
  cellBytes: 64 * 1024,
  bytes: 2 * 1024 * 1024,
};
const encoder = new TextEncoder();

// Undefined means the original value cannot safely be formatted within the budget.
function formatCell(value: unknown, maxBytes: number): SqlCell | undefined {
  if (value == null) return null;
  if (value instanceof Uint8Array) {
    if (value.byteLength * 2 > maxBytes) return undefined;
    let hex = "";
    for (const byte of value) hex += byte.toString(16).padStart(2, "0");
    return hex;
  }
  const formatted =
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
      ? value
      : typeof value === "bigint"
        ? Number.isSafeInteger(Number(value))
          ? Number(value)
          : value.toString()
        : value instanceof Date
          ? value.toISOString()
          : String(value);
  if (
    typeof formatted === "string" &&
    (formatted.length > maxBytes || encoder.encode(formatted).length > maxBytes)
  )
    return undefined;
  return formatted;
}

export function formatQueryResult(
  table: Table,
  rowLimit = RESULT_ROW_LIMIT,
  limits: Readonly<ResultLimits> = RESULT_LIMITS,
): QueryResult {
  if (
    [rowLimit, ...Object.values(limits)].some(
      (n) => !Number.isSafeInteger(n) || n < 1,
    )
  )
    throw new RangeError("Result limits must be positive integers.");
  const reasons = new Set<LimitReason>();
  const fields = table.schema.fields;
  if (fields.length > limits.columns) reasons.add("columns");
  const columns: { name: string; type: string }[] = [];
  let bytes = 0;
  for (const field of fields.slice(0, limits.columns)) {
    const name = field.name;
    const type = field.type.toString();
    if (
      name.length > limits.cellBytes ||
      type.length > limits.cellBytes ||
      encoder.encode(name).length > limits.cellBytes ||
      encoder.encode(type).length > limits.cellBytes
    ) {
      reasons.add("cell-size");
      columns.push({ name: "[column exceeds limit]", type: "" });
    } else columns.push({ name, type });
    bytes +=
      encoder.encode(JSON.stringify(columns[columns.length - 1])).length + 1;
    if (bytes > limits.bytes) {
      reasons.add("bytes");
      columns.pop();
      break;
    }
  }
  const rows: SqlCell[][] = [];
  const count = Math.min(table.numRows, rowLimit, limits.rows);
  if (table.numRows > limits.rows && limits.rows < rowLimit)
    reasons.add("cells");
  if (columns.length) {
    for (let row = 0; row < count; row++) {
      if ((row + 1) * columns.length > limits.cells) {
        reasons.add("cells");
        break;
      }
      const values: SqlCell[] = [];
      let rowBytes = 2;
      for (let column = 0; column < columns.length; column++) {
        const value = formatCell(
          table.getChildAt(column)?.get(row),
          limits.cellBytes,
        );
        if (value === undefined) reasons.add("cell-size");
        const cell = value === undefined ? "[cell exceeds limit]" : value;
        rowBytes += encoder.encode(JSON.stringify(cell)).length + 1;
        if (bytes + rowBytes > limits.bytes) break;
        values.push(cell);
      }
      if (values.length !== columns.length) {
        reasons.add("bytes");
        break;
      }
      bytes += rowBytes;
      rows.push(values);
    }
  }
  const result: QueryResult = {
    columns,
    rows,
    truncated: table.numRows > rowLimit || reasons.size > 0,
    rowLimit,
  };
  if (reasons.size) result.limitsReached = [...reasons];
  return result;
}

// A view-only projection. The original result remains intact for validation.
export function displayQueryResult(
  result: QueryResult,
  rows = 100,
  columns = 40,
  chars = 512,
) {
  const visibleColumns = result.columns.slice(0, columns);
  let shortened = result.rows.length > rows || result.columns.length > columns;
  const visibleRows = result.rows.slice(0, rows).map((row) =>
    row.slice(0, columns).map((cell) => {
      if (typeof cell !== "string" || cell.length <= chars) return cell;
      shortened = true;
      return cell.slice(0, chars) + "…";
    }),
  );
  return { columns: visibleColumns, rows: visibleRows, shortened };
}

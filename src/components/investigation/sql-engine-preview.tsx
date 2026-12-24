"use client";
import { useEffect, useRef, useState } from "react";
import { Database, Play, RotateCcw } from "lucide-react";
import { BrowserSqlEngine } from "@/lib/sql/engine";
import type { QueryResult, SqlEngineStatus } from "@/types/sql-engine";

export function SqlEnginePreview({ caseId }: { caseId: string }) {
  const engine = useRef<BrowserSqlEngine | null>(null);
  const [status, setStatus] = useState<SqlEngineStatus>("idle");
  const [query, setQuery] = useState(
    "SELECT * FROM suspects ORDER BY id LIMIT 10",
  );
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const instance = new BrowserSqlEngine();
    engine.current = instance;
    return () => {
      engine.current = null;
      void instance.dispose();
    };
  }, [caseId]);
  async function initialize() {
    if (!engine.current) return;
    setStatus("loading");
    setError("");
    setResult(null);
    try {
      await engine.current.loadInvestigation(caseId);
      setStatus(engine.current.status);
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  async function execute() {
    if (!engine.current) return;
    setStatus("executing");
    setError("");
    setResult(null);
    try {
      const next = await engine.current.execute(query);
      setResult(next);
      setStatus(engine.current.status);
    } catch (cause) {
      setStatus(engine.current.status);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  return (
    <section className="engine-preview" aria-labelledby="engine-preview-title">
      <div className="section-kicker">
        <span /> Browser SQL engine
      </div>
      <h2 id="engine-preview-title">Inspect the case records</h2>
      <p>
        This technical preview runs read-only SQL locally in DuckDB-WASM. The
        full investigation workspace arrives in Phase 6.
      </p>
      <div className="engine-toolbar">
        <span className={`engine-status engine-status-${status}`} role="status">
          Engine · {status}
        </span>
        {status === "ready" ? (
          <button
            type="button"
            className="button button-outline button-small"
            onClick={initialize}
          >
            <RotateCcw size={15} aria-hidden="true" /> Reset dataset
          </button>
        ) : (
          <button
            type="button"
            className="button button-primary button-small"
            onClick={initialize}
            disabled={status === "loading" || status === "executing"}
          >
            <Database size={15} aria-hidden="true" />{" "}
            {status === "loading" ? "Loading..." : "Load case dataset"}
          </button>
        )}
      </div>
      {status === "ready" || status === "executing" ? (
        <div className="engine-query">
          <label htmlFor="sql-query">SQL query</label>
          <textarea
            id="sql-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            spellCheck={false}
            rows={4}
          />
          <button
            type="button"
            className="button button-primary button-small"
            onClick={execute}
            disabled={status === "executing"}
          >
            <Play size={15} aria-hidden="true" /> Run query
          </button>
        </div>
      ) : null}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="engine-results">
          <div className="engine-result-summary" role="status">
            {result.rows.length} rows shown
            {result.truncated ? ` · limited to ${result.rowLimit}` : ""}
          </div>
          <div className="engine-table-scroll">
            <table>
              <thead>
                <tr>
                  {result.columns.map((column) => (
                    <th scope="col" key={column.name}>
                      <span>{column.name}</span>
                      <small>{column.type}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, columnIndex) => (
                      <td key={columnIndex}>
                        {cell === null ? <em>NULL</em> : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rows.length === 0 && (
            <p className="engine-empty">No rows matched this query.</p>
          )}
        </div>
      )}
    </section>
  );
}

"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Database,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { CaseFile } from "@/data/cases";
import type { PublicCaseDocument } from "@/lib/managed-case";
import { managedRuntime } from "@/lib/managed-runtime";
import { BrowserSqlEngine } from "@/lib/sql/engine";
import { runLocalQuery } from "@/lib/sql/run-local-query";
import { readInvestigationSchema, type SchemaTable } from "@/lib/sql/schema";
import { displayQueryResult } from "@/lib/sql/results";
import type { QueryResult, SqlEngineStatus } from "@/types/sql-engine";
import {
  SqlEditor,
  type SqlEditorHandle,
} from "@/components/investigation/sql-editor";
import { Reveal } from "@/components/shared/reveal";
import { getCaseObjectives } from "@/data/player-objectives";
import { getCaseHints, getObjectiveHints } from "@/data/player-hints";
import { readBuiltinHint } from "@/app/actions/player-content";
import { requestObjectiveChallenge } from "@/app/actions/objective-challenge";
import { HintPanel } from "@/components/investigation/hint-panel";
import { CaseCompletionPanel } from "@/components/investigation/case-completion-panel";
import { getObjectiveStatus, isCaseSolved } from "@/lib/objectives/validation";
import { caseSession } from "@/lib/game/session";
import {
  SubmissionFailure,
  useGameSession,
} from "@/components/shared/game-session-provider";
import type { SubmissionChallenge } from "@/types/game";
import type { ObjectiveFeedback } from "@/types/objectives";
import type { InvestigationHint } from "@/types/hints";
import { createClient } from "@/lib/supabase/client";
import {
  ObjectiveCheck,
  ObjectivePanel,
} from "@/components/investigation/objective-panel";

type HistoryEntry = { query: string; at: number };
const START_QUERY = "SELECT * FROM suspects ORDER BY id LIMIT 10";
const HISTORY_LIMIT = 25;
const STACKED_WORKSPACE = "(max-width: 950px)";
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 420;
const MIN_MAIN_WIDTH = 360;
function historyKey(caseId: string) {
  return `sql-detective:query-history:${caseId}`;
}

function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function SchemaExplorer({ tables }: { tables: SchemaTable[] }) {
  return (
    <section className="workspace-sidebar-section">
      <div className="workspace-sidebar-heading">
        <Database size={16} aria-hidden="true" />
        <h2>Database schema</h2>
        <span>{tables.length}</span>
      </div>
      {tables.length ? (
        <div className="schema-tables">
          {tables.map((table) => (
            <details key={table.name} className="schema-table">
              <summary>
                <ChevronRight size={15} aria-hidden="true" />
                <span>{table.name}</span>
                <small>{table.columns.length}</small>
              </summary>
              <ul>
                {table.columns.map((column) => (
                  <li key={column.name}>
                    <span>{column.name}</span>
                    <small>{column.type}</small>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ) : (
        <p className="workspace-muted">
          Tables appear when the case dataset is ready.
        </p>
      )}
    </section>
  );
}
function ResultsPanel({
  result,
  error,
  status,
  duration,
}: {
  result: QueryResult | null;
  error: string;
  status: SqlEngineStatus;
  duration: number | null;
}) {
  const display = useMemo(
    () => (result ? displayQueryResult(result) : null),
    [result],
  );
  return (
    <section className="workspace-results" aria-labelledby="results-title">
      <div className="workspace-panel-heading">
        <div>
          <span className="micro-label">Output / 02</span>
          <h2 id="results-title">Query results</h2>
        </div>
        <div className="result-meta">
          {duration !== null && <span>{duration.toFixed(0)} ms</span>}
          {result && (
            <span>
              {result.rows.length} rows{result.truncated ? " · capped" : ""}
            </span>
          )}
        </div>
      </div>
      {status === "executing" ? (
        <div className="results-placeholder" role="status">
          Running query in the browser…
        </div>
      ) : error ? (
        <div className="results-error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <div>
            <strong>SQL error</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : result ? (
        <>
          {result.rows.length === 0 && (
            <p className="results-empty">Query completed. No rows matched.</p>
          )}
          <div
            className="engine-table-scroll"
            role="region"
            aria-label="Scrollable query results"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {display?.columns.map((column, index) => (
                    <th scope="col" key={`${column.name}-${index}`}>
                      {column.name}
                      <small>{column.type}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {display?.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>
                        {cell === null ? <em>NULL</em> : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.truncated && (
            <p className="workspace-muted">
              {result.limitsReached
                ? `Result safety limit reached (${result.limitsReached.join(", ")}). Narrow the query before checking evidence.`
                : `Showing the first ${result.rowLimit} rows. Narrow the query before checking evidence.`}
            </p>
          )}
          {display?.shortened && !result.truncated && (
            <p className="workspace-muted">
              Display preview shortened. Complete eligible results remain
              available for checking evidence.
            </p>
          )}
        </>
      ) : (
        <div className="results-placeholder">
          <Database size={24} aria-hidden="true" />
          <span>Run a query to inspect case records.</span>
        </div>
      )}
    </section>
  );
}

export function InvestigationWorkspace({
  caseFile,
  document,
}: {
  caseFile: CaseFile;
  document?: PublicCaseDocument;
}) {
  const game = useGameSession();
  const recordQuery = game.recordQuery;
  const currentCase = caseSession(game.state, caseFile.id);
  const progress = currentCase.progress;
  const hintProgress = currentCase.hints;
  const objectives = useMemo(
    () =>
      document
        ? managedRuntime(caseFile.id, document).objectives
        : getCaseObjectives(caseFile.id),
    [caseFile.id, document],
  );
  const caseHints = useMemo(
    () =>
      document
        ? managedRuntime(caseFile.id, document).hints
        : getCaseHints(caseFile.id),
    [caseFile.id, document],
  );
  const engineRef = useRef<BrowserSqlEngine | null>(null);
  const editorRef = useRef<SqlEditorHandle | null>(null);
  const [draft, setDraft] = useState(START_QUERY);
  const [engineGeneration, setEngineGeneration] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const collapseRef = useRef<HTMLButtonElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const resizeRef = useRef<{
    x: number;
    width: number;
    pointerId: number;
  } | null>(null);
  const busyRef = useRef(false);
  const [status, setStatus] = useState<SqlEngineStatus>("loading");
  const [loadError, setLoadError] = useState("");
  const [tables, setTables] = useState<SchemaTable[]>([]);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [queryError, setQueryError] = useState("");
  const [duration, setDuration] = useState<number | null>(null);
  const [telemetry, setTelemetry] = useState({ pending: 0, failed: 0 });
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const historyRef = useRef<HistoryEntry[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(285);
  const [selectedObjectiveId, setSelectedObjectiveId] = useState(
    objectives.find(
      (objective) => getObjectiveStatus(objective, progress) === "available",
    )?.id ??
      objectives.at(-1)?.id ??
      "",
  );
  const [feedback, setFeedback] = useState<ObjectiveFeedback | null>(null);
  const [saveError, setSaveError] = useState("");
  const [hintCopy, setHintCopy] = useState<Record<string, InvestigationHint>>(
    {},
  );
  const [checking, setChecking] = useState(false);
  const checkBusyRef = useRef(false);
  const pendingSubmission = useRef<{
    key: string;
    challenge: SubmissionChallenge;
  } | null>(null);
  const selectionTouched = useRef(false);
  const selectedObjective =
    objectives.find((objective) => objective.id === selectedObjectiveId) ??
    objectives[0];
  const selectedHints = useMemo(
    () =>
      selectedObjective
        ? getObjectiveHints(caseHints, selectedObjective.id)
        : [],
    [caseHints, selectedObjective],
  );
  useEffect(() => {
    if (!selectedObjective || (document && game.mode !== "authenticated"))
      return;
    let active = true;
    const revealed = selectedHints.filter((hint) =>
      hintProgress.revealedHintIds.includes(hint.id),
    );
    void Promise.all(
      revealed.map(async (hint) => {
        if (!document) {
          const token =
            sessionStorage.getItem(
              `sql-detective:hint:${selectedObjective.id}`,
            ) ?? "";
          return (
            await readBuiltinHint(
              caseFile.id,
              selectedObjective.id,
              hint.id,
              token,
            )
          ).hint;
        }
        const { data, error } = await createClient().rpc(
          "revealed_managed_hint",
          {
            p_case_id: caseFile.id,
            p_objective_id: selectedObjective.id,
            p_hint_id: hint.id,
          },
        );
        if (
          error ||
          typeof data?.title !== "string" ||
          typeof data?.content !== "string"
        )
          throw new Error("Revealed hint could not be loaded.");
        return {
          ...hint,
          title: data.title as string,
          content: data.content as string,
        };
      }),
    )
      .then((items) => {
        if (active && items.length)
          setHintCopy((previous) => ({
            ...previous,
            ...Object.fromEntries(items.map((hint) => [hint.id, hint])),
          }));
      })
      .catch(() => {
        if (active)
          setSaveError(
            "Revealed hint could not be loaded. Select the objective again to retry.",
          );
      });
    return () => {
      active = false;
    };
  }, [
    document,
    game.mode,
    caseFile.id,
    selectedObjective,
    selectedHints,
    hintProgress,
  ]);
  useEffect(() => {
    if (game.mode !== "authenticated" || selectionTouched.current) return;
    const upcoming = objectives.find(
      (objective) => getObjectiveStatus(objective, progress) === "available",
    );
    if (!upcoming) return;
    const frame = requestAnimationFrame(() =>
      setSelectedObjectiveId(upcoming.id),
    );
    return () => cancelAnimationFrame(frame);
  }, [game.mode, objectives, progress]);
  const schema = useMemo(
    () =>
      Object.fromEntries(
        tables.map((table) => [
          table.name,
          table.columns.map((column) => column.name),
        ]),
      ),
    [tables],
  );

  useEffect(() => {
    const media = window.matchMedia(STACKED_WORKSPACE);
    const closeOnNarrow = () => {
      if (media.matches) setSidebarOpen(false);
    };
    closeOnNarrow();
    media.addEventListener("change", closeOnNarrow);
    return () => media.removeEventListener("change", closeOnNarrow);
  }, []);

  useEffect(() => {
    let active = true;
    const engine = new BrowserSqlEngine();
    engineRef.current = engine;
    const historyFrame = requestAnimationFrame(() => {
      try {
        const saved: unknown = JSON.parse(
          sessionStorage.getItem(historyKey(caseFile.id)) ?? "[]",
        );
        if (Array.isArray(saved)) {
          const entries = saved
            .filter(
              (item): item is HistoryEntry =>
                typeof item?.query === "string" && typeof item?.at === "number",
            )
            .slice(0, HISTORY_LIMIT);
          historyRef.current = entries;
          setHistory(entries);
        }
      } catch {
        sessionStorage.removeItem(historyKey(caseFile.id));
      }
    });
    void (async () => {
      try {
        await engine.loadInvestigation(caseFile.id, document);
        const nextTables = await readInvestigationSchema(engine);
        if (active) {
          setTables(nextTables);
          setStatus("ready");
        }
      } catch (cause) {
        if (active) {
          setLoadError(cause instanceof Error ? cause.message : String(cause));
          setStatus("error");
        }
      }
    })();
    return () => {
      active = false;
      cancelAnimationFrame(historyFrame);
      engineRef.current = null;
      void engine.dispose();
    };
  }, [caseFile.id, document, engineGeneration]);

  const runQuery = async () => {
    const engine = engineRef.current;
    const query = editorRef.current?.getValue().trim() ?? "";
    if (!engine || status !== "ready" || busyRef.current || !query) return;
    busyRef.current = true;
    setStatus("executing");
    setQueryError("");
    setResult(null);
    setDuration(null);
    setFeedback(null);
    setSaveError("");
    const entry = { query, at: Date.now() };
    const nextHistory = [
      entry,
      ...historyRef.current.filter((item) => item.query !== query),
    ].slice(0, HISTORY_LIMIT);
    historyRef.current = nextHistory;
    try {
      sessionStorage.setItem(
        historyKey(caseFile.id),
        JSON.stringify(nextHistory),
      );
    } catch {
      // Query execution still works when browser storage is unavailable.
    }
    setHistory(nextHistory);
    try {
      await runLocalQuery({
        execute: () => engine.execute(query),
        isActive: () => engineRef.current === engine,
        onResult: (next, elapsed) => {
          setResult(next);
          setDuration(elapsed);
        },
        onError: (cause, elapsed) => {
          setQueryError(cause instanceof Error ? cause.message : String(cause));
          setDuration(elapsed);
        },
        recordActivity: (successful) =>
          recordQuery(caseFile.id, query, successful),
        onActivityStart: () =>
          setTelemetry((current) => ({
            ...current,
            pending: current.pending + 1,
          })),
        onActivitySettled: (successful) =>
          setTelemetry((current) => ({
            pending: current.pending - 1,
            failed: current.failed + (successful ? 0 : 1),
          })),
      });
    } finally {
      if (engineRef.current === engine) {
        busyRef.current = false;
        if (engine.status === "error") {
          setDraft(editorRef.current?.getValue() ?? query);
          setLoadError(
            engine.lastError ?? "The case database needs to be reopened.",
          );
          setStatus("error");
        } else setStatus("ready");
      }
    }
  };
  const clearEditor = () => {
    editorRef.current?.setValue("");
    setQueryError("");
  };
  const checkResult = async () => {
    if (
      !result ||
      !selectedObjective ||
      status !== "ready" ||
      checkBusyRef.current
    )
      return;
    checkBusyRef.current = true;
    setChecking(true);
    setSaveError("");
    try {
      if (result.truncated) {
        setSaveError(
          "The result was capped. Narrow the query before checking evidence.",
        );
        return;
      }
      let submission: SubmissionChallenge | undefined;
      if (game.mode === "authenticated") {
        const version = caseFile.id.startsWith("managed-")
          ? caseFile.id.slice(8)
          : "v1";
        const key = JSON.stringify([
          caseFile.id,
          version,
          selectedObjective.id,
          result,
        ]);
        if (pendingSubmission.current?.key !== key) {
          const challenge = await requestObjectiveChallenge(
            caseFile.id,
            version,
            selectedObjective.id,
          );
          if (!challenge.ok) throw new Error(challenge.message);
          pendingSubmission.current = {
            key,
            challenge: {
              challengeId: challenge.challengeId,
              requestId: newRequestId(),
              caseVersion: version,
            },
          };
        }
        submission = pendingSubmission.current.challenge;
      }
      const next = await game.submit(
        selectedObjective,
        objectives,
        result,
        submission,
      );
      pendingSubmission.current = null;
      setFeedback(next);
      if (next.outcome === "correct") {
        const upcoming = objectives.find(
          (objective) =>
            getObjectiveStatus(objective, next.progress) === "available",
        );
        if (upcoming) setSelectedObjectiveId(upcoming.id);
      }
    } catch (cause) {
      if (cause instanceof SubmissionFailure && !cause.keepRequest)
        pendingSubmission.current = null;
      setSaveError(
        cause instanceof Error ? cause.message : "Result could not be saved.",
      );
    } finally {
      checkBusyRef.current = false;
      setChecking(false);
    }
  };
  const clearHistory = () => {
    sessionStorage.removeItem(historyKey(caseFile.id));
    historyRef.current = [];
    setHistory([]);
  };
  const retry = () => {
    busyRef.current = false;
    setLoadError("");
    setQueryError("");
    setResult(null);
    setDuration(null);
    setTelemetry({ pending: 0, failed: 0 });
    setStatus("loading");
    setEngineGeneration((generation) => generation + 1);
  };
  function resizeSidebar(width: number) {
    const available = (shellRef.current?.clientWidth ?? 0) - MIN_MAIN_WIDTH - 7;
    const max = Math.min(MAX_SIDEBAR_WIDTH, available);
    setSidebarWidth(Math.max(MIN_SIDEBAR_WIDTH, Math.min(max, width)));
  }
  function toggleSidebar(open: boolean) {
    const previousFocus = window.document.activeElement;
    setSidebarOpen(open);
    requestAnimationFrame(() => {
      const active = window.document.activeElement;
      if (active === previousFocus || active === window.document.body) {
        (open ? collapseRef.current : expandRef.current)?.focus();
      }
    });
  }
  return (
    <main id="main" className="workspace-page">
      <div className="container workspace-case-header">
        <div>
          <Link href={`/cases/${caseFile.id}`} className="back-link">
            <ArrowLeft size={15} aria-hidden="true" /> Exit investigation
          </Link>
          <div className="section-kicker">
            <span /> Investigation terminal
          </div>
          <h1>{caseFile.title}</h1>
          <div className="workspace-case-meta">
            <span
              className={`difficulty difficulty-${caseFile.difficulty.toLowerCase()}`}
            >
              {caseFile.difficulty}
            </span>
            <span className="case-status status-in-progress">
              {isCaseSolved(objectives, progress)
                ? "Case complete"
                : "Session in progress"}
            </span>
            <span>
              {game.mode === "authenticated"
                ? "Progress saved to your account"
                : game.mode === "loading"
                  ? "Restoring saved progress…"
                  : "Guest session · progress not saved"}
            </span>
          </div>
          {document && game.mode === "guest" && (
            <p className="workspace-muted">
              <Link href="/sign-in">Sign in</Link> to validate this case and
              reveal its hints.
            </p>
          )}
        </div>
        <div className="workspace-case-mark" aria-hidden="true">
          SD / {caseFile.id.toUpperCase().replaceAll("-", " ")}
        </div>
      </div>
      <div
        ref={shellRef}
        className="container workspace-shell"
        style={
          {
            "--workspace-sidebar-width": sidebarOpen
              ? `${sidebarWidth}px`
              : "0px",
          } as React.CSSProperties
        }
      >
        {sidebarOpen && (
          <aside className="workspace-sidebar" aria-label="Case reference">
            <div className="workspace-sidebar-top">
              <span>CASE REFERENCE</span>
              <button
                ref={collapseRef}
                type="button"
                className="icon-button"
                aria-label="Collapse case reference"
                onClick={() => toggleSidebar(false)}
              >
                <PanelLeftClose size={18} />
              </button>
            </div>
            <section className="workspace-sidebar-section">
              <div className="workspace-sidebar-heading">
                <h2>Briefing</h2>
              </div>
              <p>{caseFile.incident.summary}</p>
              <div className="workspace-victim">
                Victim <strong>{caseFile.victim.name}</strong>
              </div>
            </section>
            {objectives.length > 0 && (
              <ObjectivePanel
                objectives={objectives}
                progress={progress}
                selectedId={selectedObjectiveId}
                saved={game.mode === "authenticated"}
                onSelect={(id) => {
                  selectionTouched.current = true;
                  setSelectedObjectiveId(id);
                  setFeedback(null);
                }}
              />
            )}
            <SchemaExplorer tables={tables} />
          </aside>
        )}
        {sidebarOpen && (
          <div
            className="workspace-resizer"
            role="separator"
            aria-label="Resize case reference"
            aria-orientation="vertical"
            aria-valuenow={sidebarWidth}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            tabIndex={0}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus();
              resizeRef.current = {
                x: event.clientX,
                width: sidebarWidth,
                pointerId: event.pointerId,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = resizeRef.current;
              if (drag?.pointerId === event.pointerId)
                resizeSidebar(drag.width + event.clientX - drag.x);
            }}
            onPointerUp={(event) => {
              if (resizeRef.current?.pointerId === event.pointerId) {
                resizeRef.current = null;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onLostPointerCapture={() => {
              resizeRef.current = null;
            }}
            onKeyDown={(event) => {
              const widths: Record<string, number> = {
                ArrowLeft: sidebarWidth - 16,
                ArrowRight: sidebarWidth + 16,
                Home: MIN_SIDEBAR_WIDTH,
                End: MAX_SIDEBAR_WIDTH,
              };
              if (event.key in widths) {
                event.preventDefault();
                resizeSidebar(widths[event.key]);
              }
            }}
          />
        )}
        <div className="workspace-main">
          <div className="workspace-toolbar">
            <div>
              {!sidebarOpen && (
                <button
                  ref={expandRef}
                  type="button"
                  className="icon-button"
                  aria-label="Expand case reference"
                  onClick={() => toggleSidebar(true)}
                >
                  <PanelLeftOpen size={19} />
                </button>
              )}
              <span className="workspace-live-dot" />{" "}
              <span>Browser database</span>
            </div>
            <span
              className={`engine-status engine-status-${status}`}
              role="status"
            >
              {status === "loading"
                ? "Loading dataset"
                : status === "executing"
                  ? "Executing query"
                  : status === "error"
                    ? "Engine error"
                    : "Ready"}
            </span>
          </div>
          {(saveError || game.syncError) && (
            <div className="workspace-load-error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <div>
                <p>{saveError || game.syncError}</p>
                {game.syncError && (
                  <button
                    type="button"
                    className="button button-outline button-small"
                    onClick={() => void game.retrySession()}
                  >
                    Retry saved progress
                  </button>
                )}
              </div>
            </div>
          )}
          {status === "error" ? (
            <div className="workspace-load-error" role="alert">
              <CircleAlert size={20} aria-hidden="true" />
              <div>
                <strong>Case database needs to be reopened</strong>
                <p>{loadError}</p>
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={retry}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Retry
                </button>
              </div>
            </div>
          ) : (
            <Reveal entrance>
              <section
                className="workspace-editor-panel"
                aria-labelledby="editor-title"
              >
                <div className="workspace-panel-heading">
                  <div>
                    <span className="micro-label">Query / 01</span>
                    <h2 id="editor-title">SQL editor</h2>
                  </div>
                  <span className="workspace-shortcut">
                    Ctrl/⌘ + Enter to run
                  </span>
                </div>
                <div className="workspace-editor-wrap">
                  <SqlEditor
                    editorRef={editorRef}
                    initialValue={draft}
                    schema={schema}
                    onRun={runQuery}
                    onClear={clearEditor}
                  />
                </div>
                <div className="workspace-editor-actions">
                  <span>Read-only SQL · Ctrl/⌘ + Space for suggestions</span>
                  <div>
                    <button
                      type="button"
                      className="button button-outline button-small"
                      onClick={clearEditor}
                    >
                      <Trash2 size={15} aria-hidden="true" /> Clear
                    </button>
                    <button
                      type="button"
                      className="button button-primary button-small"
                      onClick={() => void runQuery()}
                      disabled={
                        status !== "ready" ||
                        game.mode === "loading" ||
                        game.mode === "error"
                      }
                    >
                      <Play size={15} aria-hidden="true" /> Run Query
                    </button>
                  </div>
                </div>
              </section>
              <ResultsPanel
                result={result}
                error={queryError}
                status={status}
                duration={duration}
              />
              {(telemetry.pending > 0 || telemetry.failed > 0) && (
                <div className="workspace-muted" role="status">
                  {telemetry.pending > 0 && (
                    <span>Syncing query activity. </span>
                  )}
                  {telemetry.failed > 0 && (
                    <>
                      <span>
                        Some query activity could not be synced. Local results
                        are unaffected.{" "}
                      </span>
                      <button
                        type="button"
                        className="history-clear"
                        onClick={() =>
                          setTelemetry((current) => ({ ...current, failed: 0 }))
                        }
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              )}
              {selectedObjective && (
                <ObjectiveCheck
                  objective={selectedObjective}
                  progress={progress}
                  feedback={feedback}
                  canCheck={
                    result !== null &&
                    !queryError &&
                    status === "ready" &&
                    !checking &&
                    game.mode !== "loading" &&
                    game.mode !== "error"
                  }
                  onCheck={checkResult}
                />
              )}
              {currentCase.completion && (
                <CaseCompletionPanel
                  title={caseFile.title}
                  currentCase={currentCase}
                  game={game.state}
                />
              )}
              {selectedObjective && selectedHints.length > 0 && (
                <HintPanel
                  hints={selectedHints.map((hint) => hintCopy[hint.id] ?? hint)}
                  progress={hintProgress}
                  onReveal={(hintId) => {
                    void (async () => {
                      if (!document && game.mode !== "authenticated") {
                        const key = `sql-detective:hint:${selectedObjective.id}`;
                        const response = await readBuiltinHint(
                          caseFile.id,
                          selectedObjective.id,
                          hintId,
                          sessionStorage.getItem(key) ?? "",
                        );
                        sessionStorage.setItem(key, response.token);
                      }
                      await game.reveal(caseFile.id, selectedHints, hintId);
                    })().catch((cause: unknown) =>
                      setSaveError(
                        cause instanceof Error
                          ? cause.message
                          : "Hint could not be saved.",
                      ),
                    );
                  }}
                />
              )}
            </Reveal>
          )}
          <section
            className="workspace-history"
            aria-labelledby="history-title"
          >
            <div className="workspace-panel-heading">
              <div>
                <span className="micro-label">Session / 03</span>
                <h2 id="history-title">
                  <History size={17} aria-hidden="true" /> Query history
                </h2>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  className="history-clear"
                  onClick={clearHistory}
                >
                  Clear history
                </button>
              )}
            </div>
            {history.length ? (
              <ul>
                {history.map((entry) => (
                  <li key={entry.at}>
                    <button
                      type="button"
                      onClick={() => editorRef.current?.setValue(entry.query)}
                      title="Load query into editor"
                    >
                      <code>{entry.query}</code>
                      <span>
                        <Clock3 size={12} aria-hidden="true" />{" "}
                        {new Date(entry.at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        <ChevronRight size={14} aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="workspace-muted">
                Queries you run will appear here for this browser tab only.
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

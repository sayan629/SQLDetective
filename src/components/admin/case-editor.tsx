"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  manageCase,
  loadObservatoryExample,
  loadAdminCaseVersions,
  loadAdminCaseVersion,
  loadAdminCase,
  loadAdminCaseSummaries,
} from "@/app/admin/actions";
import type {
  AdminCaseRecord,
  AdminCatalogPage,
  AdminCatalogFilters,
} from "@/lib/case-catalog";
import {
  emptyDocument,
  validateDocument,
  type CaseDocument,
  type DatasetTable,
  type ManagedObjective,
} from "@/lib/managed-case";
import { BrowserSqlEngine } from "@/lib/sql/engine";
import { DatasetBuilder, ObjectiveBuilder } from "./content-builders";

type RecordItem = AdminCaseRecord;

function VersionHistory({
  caseId,
  onCopy,
}: {
  caseId: string;
  onCopy: (document: CaseDocument) => void;
}) {
  const [versions, setVersions] = useState<Awaited<
    ReturnType<typeof loadAdminCaseVersions>
  > | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [pending, start] = useTransition();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function loadPage(next: number) {
    start(async () => {
      setError("");
      try {
        setVersions(await loadAdminCaseVersions(caseId, next));
        setPage(next);
      } catch {
        setError("Version history could not be loaded.");
      }
    });
  }
  return (
    <details className="admin-advanced">
      <summary>Published version history</summary>
      <p className="admin-help">
        Copy a historical version into the draft to edit it. Published versions
        remain unchanged.
      </p>
      <button
        className="button button-outline"
        disabled={pending}
        onClick={() => loadPage(0)}
      >
        {pending ? "Loading versions…" : "Load version history"}
      </button>
      {error && <p role="alert">{error}</p>}
      {versions?.items.length === 0 && <p>No published versions yet.</p>}
      {versions?.items.map((version) => (
        <div key={version.id}>
          <button
            className="button button-outline"
            disabled={pending}
            onClick={() => {
              if (
                window.confirm(
                  "Replace the current editor contents with this version?",
                )
              )
                start(async () => {
                  try {
                    const document = await loadAdminCaseVersion(
                      caseId,
                      version.id,
                    );
                    if (mounted.current) onCopy(document);
                  } catch {
                    if (mounted.current)
                      setError("Version could not be loaded.");
                  }
                });
            }}
          >
            Copy version {version.version} into draft
          </button>{" "}
          <time dateTime={version.created_at}>
            {new Date(version.created_at).toLocaleDateString()}
          </time>
        </div>
      ))}
      {versions && (
        <div className="leaderboard-pagination">
          {versions.total > 0 &&
            `${versions.items.length} of ${versions.total} versions`}
          <button
            disabled={pending || page === 0}
            onClick={() => loadPage(page - 1)}
          >
            Previous
          </button>
          <button
            disabled={pending || (page + 1) * 20 >= versions.total}
            onClick={() => loadPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </details>
  );
}

function issueSection(
  issue: string,
): "metadata" | "dataset" | "objectives" | "json" {
  if (issue.startsWith("Invalid JSON") || issue.startsWith("Malformed"))
    return "json";
  if (
    /table|column|seed|relationship|references/i.test(issue) &&
    !/objective|expected/i.test(issue)
  )
    return "dataset";
  if (/objective|expected|hints|dependencies/i.test(issue)) return "objectives";
  return "metadata";
}

export function AdminCases({ initial }: { initial: AdminCatalogPage }) {
  const router = useRouter();
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [doc, setDoc] = useState<CaseDocument>(emptyDocument);
  const [slug, setSlug] = useState("");
  const [tables, setTables] = useState("[]");
  const [objectives, setObjectives] = useState("[]");
  const [message, setMessage] = useState("");
  const [importError, setImportError] = useState("");
  const [slugError, setSlugError] = useState("");
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(0);
  const [catalog, setCatalog] = useState(initial);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const openRequest = useRef(0);
  const baseline = useRef(JSON.stringify([emptyDocument(), "[]", "[]", ""]));
  const filters = useMemo<AdminCatalogFilters>(
    () => ({
      search: query,
      status,
      difficulty,
      sort: sort === "created" ? "created" : "updated",
      page,
    }),
    [query, status, difficulty, sort, page],
  );
  const requestKey = JSON.stringify([filters, catalogRevision]);
  const lastRequest = useRef(requestKey);
  useEffect(() => {
    if (lastRequest.current === requestKey) {
      const timer = window.setTimeout(() => setCatalogLoading(false), 0);
      return () => window.clearTimeout(timer);
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setCatalogLoading(true);
      setCatalogError("");
      void loadAdminCaseSummaries(filters)
        .then((next) => {
          if (active) {
            setCatalog(next);
            lastRequest.current = requestKey;
          }
        })
        .catch(() => {
          if (active)
            setCatalogError("Case list unavailable. Try changing the filters.");
        })
        .finally(() => {
          if (active) setCatalogLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filters, requestKey]);
  const [pending, start] = useTransition();
  const editorSection = useRef<HTMLElement>(null);
  const issueSummary = useRef<HTMLDivElement>(null);
  const datasetDetails = useRef<HTMLDetailsElement>(null);
  const objectiveDetails = useRef<HTMLDetailsElement>(null);
  const jsonDetails = useRef<HTMLDetailsElement>(null);
  function showIssues(issues: string[]) {
    setValidationErrors(issues);
    setMessage("");
    requestAnimationFrame(() => {
      if (
        issues.some((issue) => issueSection(issue) === "dataset") &&
        datasetDetails.current
      )
        datasetDetails.current.open = true;
      if (
        issues.some((issue) => issueSection(issue) === "objectives") &&
        objectiveDetails.current
      )
        objectiveDetails.current.open = true;
      if (
        issues.some((issue) => issueSection(issue) === "json") &&
        jsonDetails.current
      )
        jsonDetails.current.open = true;
      issueSummary.current?.focus();
    });
  }
  function fieldError(key: string, value: string | number) {
    if (
      validationErrors.includes(
        "Complete all case, victim and incident fields.",
      ) &&
      key !== "cover" &&
      key !== "minutes" &&
      key !== "difficulty" &&
      (typeof value !== "string" || !value.trim() || value.length > 10000)
    )
      return "Complete this field.";
    if (
      (key === "minutes" || key === "difficulty") &&
      validationErrors.includes(
        "Choose a difficulty and a duration between 1 and 1440 minutes.",
      ) &&
      ((key === "difficulty" &&
        !["Beginner", "Intermediate", "Advanced", "Expert"].includes(
          String(value),
        )) ||
        (key === "minutes" &&
          (typeof value !== "number" ||
            !Number.isInteger(value) ||
            value < 1 ||
            value > 1440)))
    )
      return "Check the difficulty and duration.";
    if (
      key === "cover" &&
      validationErrors.includes("Cover must be empty or a local /images/ path.")
    )
      return "Use an empty value or a local /images/ path.";
    return undefined;
  }
  function errorProps(key: string, error: string | undefined) {
    return error
      ? {
          "aria-invalid": true as const,
          "aria-describedby": "admin-error-" + key,
        }
      : {};
  }
  function inlineError(key: string, error: string | undefined) {
    return error ? (
      <small id={"admin-error-" + key} className="admin-field-error">
        {error}
      </small>
    ) : null;
  }
  function focusEditor() {
    editorSection.current?.focus({ preventScroll: true });
    editorSection.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  }

  function fingerprint() {
    return JSON.stringify([doc, tables, objectives, slug]);
  }
  function confirmReplace() {
    return (
      fingerprint() === baseline.current ||
      window.confirm("Discard unsaved changes in the current draft?")
    );
  }
  function open(item: RecordItem | null, confirmed = false) {
    if (!confirmed && !confirmReplace()) return;
    openRequest.current++;
    setOpening(null);
    const value = item?.document ?? emptyDocument();
    const nextTables = JSON.stringify(value.tables, null, 2);
    const nextObjectives = JSON.stringify(value.objectives, null, 2);
    baseline.current = JSON.stringify([
      value,
      nextTables,
      nextObjectives,
      item?.slug ?? "",
    ]);
    setSelected(item);
    setDoc(value);
    setSlug(item?.slug ?? "");
    setTables(nextTables);
    setObjectives(nextObjectives);
    setMessage("");
    setValidationErrors([]);
    setSlugError("");
    setImportError("");
    focusEditor();
  }
  async function openExisting(id: string) {
    if (!confirmReplace()) return;
    const request = ++openRequest.current;
    setOpening(id);
    setCatalogError("");
    try {
      const item = await loadAdminCase(id);
      if (request === openRequest.current) open(item, true);
    } catch {
      if (request === openRequest.current)
        setCatalogError("Case could not be loaded.");
    } finally {
      if (request === openRequest.current) setOpening(null);
    }
  }
  function documentValue(): CaseDocument {
    return {
      ...doc,
      tables: JSON.parse(tables),
      objectives: JSON.parse(objectives),
    };
  }
  const visualTables = useMemo((): DatasetTable[] | null => {
    try {
      const parsedTables: unknown = JSON.parse(tables);
      if (
        Array.isArray(parsedTables) &&
        parsedTables.every(
          (t) =>
            t &&
            Array.isArray(t.columns) &&
            Array.isArray(t.rows) &&
            Array.isArray(t.references),
        )
      )
        return parsedTables as DatasetTable[];
    } catch {
      /* Correct invalid JSON in the advanced editor. */
    }
    return null;
  }, [tables]);
  const visualObjectives = useMemo((): ManagedObjective[] | null => {
    try {
      const parsedObjectives: unknown = JSON.parse(objectives);
      if (
        Array.isArray(parsedObjectives) &&
        parsedObjectives.every(
          (o) =>
            o &&
            Array.isArray(o.requires) &&
            Array.isArray(o.hints) &&
            Array.isArray(o.expected?.columns) &&
            Array.isArray(o.expected?.rows),
        )
      )
        return parsedObjectives as ManagedObjective[];
    } catch {
      /* Correct invalid JSON in the advanced editor. */
    }
    return null;
  }, [objectives]);
  function act(action: string) {
    const savedSnapshot = fingerprint();
    setValidationErrors([]);
    setSlugError("");
    let value: CaseDocument;
    try {
      value =
        action === "create" || action === "edit"
          ? documentValue()
          : (selected?.document ?? emptyDocument());
    } catch {
      showIssues(["Invalid JSON in dataset or objectives."]);
      return;
    }
    if (action === "publish") {
      if (
        !window.confirm(
          "Publish the saved draft as a new immutable version? Save edits first.",
        )
      )
        return;
    }
    if (
      ["archive", "unpublish", "restore"].includes(action) &&
      !window.confirm("Confirm this status change?")
    )
      return;
    start(async () => {
      if (action === "publish" && selected) {
        const engine = new BrowserSqlEngine();
        try {
          await engine.loadInvestigation(
            "admin-publication-check",
            selected.document,
          );
          await engine.execute("SELECT 1");
        } catch {
          setMessage(
            "The saved dataset could not initialize in DuckDB. Validate the draft first.",
          );
          return;
        } finally {
          await engine.dispose();
        }
      }
      const result = await manageCase({
        action,
        id: selected?.id ?? null,
        slug,
        document: value,
      });
      setMessage(result.message);
      if (
        !result.ok &&
        action === "create" &&
        (result.message.startsWith("Use a lowercase slug") ||
          result.message === "That slug already exists.")
      )
        setSlugError(result.message);
      if (result.ok) {
        if (action === "create" || action === "edit")
          baseline.current = savedSnapshot;
        if (action === "create" && result.id) {
          const now = new Date().toISOString();
          setSelected({
            id: result.id,
            slug,
            document: value,
            status: "draft",
            created_at: now,
            updated_at: now,
            published_version: null,
            title: value.title,
            description: value.description,
            difficulty: value.difficulty,
          });
          setMessage("Draft saved. You can now publish the saved version.");
        } else if (selected) {
          const status: RecordItem["status"] =
            action === "publish"
              ? "published"
              : action === "archive"
                ? "archived"
                : action === "unpublish" || action === "restore"
                  ? "draft"
                  : selected.status;
          setSelected({
            ...selected,
            document: action === "edit" ? value : selected.document,
            status,
          });
        }
        setCatalogRevision((current) => current + 1);
        router.refresh();
      }
    });
  }
  async function preview() {
    let value: CaseDocument;
    try {
      value = documentValue();
    } catch {
      showIssues(["Invalid JSON in dataset or objectives."]);
      return;
    }
    const errors = validateDocument(value);
    if (errors.length) {
      showIssues(errors);
      return;
    }
    setValidationErrors([]);
    setTesting(true);
    setMessage("Testing dataset in browser DuckDB…");
    const engine = new BrowserSqlEngine();
    try {
      await engine.loadInvestigation("admin-preview", value);
      await engine.execute("SELECT 1");
      setMessage("Dataset initialized successfully in browser DuckDB.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Dataset failed to initialize.",
      );
    } finally {
      await engine.dispose();
      setTesting(false);
    }
  }
  function insertExample() {
    if (
      !window.confirm(
        "Replace dataset and objective fields with an editable example?",
      )
    )
      return;
    setTables(
      JSON.stringify(
        [
          {
            name: "suspects",
            columns: [{ name: "name", type: "VARCHAR" }],
            rows: [["Example witness"]],
            references: [],
          },
        ],
        null,
        2,
      ),
    );
    setObjectives(
      JSON.stringify(
        [
          {
            id: "identify",
            title: "Identify the record",
            description: "Find the listed name.",
            instructions: "Return the name column.",
            requires: [],
            expected: {
              columns: [{ name: "name", kind: "text" }],
              rows: [["Example witness"]],
            },
            hints: [
              {
                level: 1,
                title: "Look at the records",
                content: "Inspect the available table.",
              },
              {
                level: 2,
                title: "Select a column",
                content: "Use SELECT to choose a column.",
              },
              {
                level: 3,
                title: "Read the name",
                content: "The suspects table contains a name column.",
              },
            ],
          },
        ],
        null,
        2,
      ),
    );
  }
  async function importDocument(file: File | undefined) {
    if (!file) return;
    setImportError("");
    try {
      const value = JSON.parse(
        (await file.text()).replace(/^\uFEFF/, ""),
      ) as CaseDocument;
      loadDocument(value);
    } catch {
      setImportError("Could not read the case JSON file.");
    }
  }
  function loadDocument(value: CaseDocument) {
    setImportError("");
    const errors = validateDocument(value);
    if (errors.length) {
      showIssues(errors);
      return;
    }
    if (!confirmReplace()) return;
    openRequest.current++;
    setOpening(null);
    baseline.current = JSON.stringify([emptyDocument(), "[]", "[]", ""]);
    setValidationErrors([]);
    setSelected(null);
    setDoc(value);
    setSlug(
      value.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 64),
    );
    setTables(JSON.stringify(value.tables, null, 2));
    setObjectives(JSON.stringify(value.objectives, null, 2));
    setMessage("Case loaded. Review the details, then save your draft.");
    focusEditor();
  }
  return (
    <>
      <div className="section-kicker">
        <span /> Administration
      </div>
      <h1>Case management</h1>
      <p className="admin-intro">
        Create a case, check its records, then publish a version for detectives.
      </p>
      <section
        className="leaderboard-surface admin-start"
        aria-labelledby="start-case-title"
      >
        <div>
          <span className="micro-label">Start here</span>
          <h2 id="start-case-title">Create a case</h2>
          <p>
            Load a ready-made case or import a JSON file. You can review every
            field before saving.
          </p>
        </div>
        <div className="admin-actions">
          <button
            className="button button-primary"
            onClick={() => {
              void loadObservatoryExample()
                .then((example) => loadDocument(example as CaseDocument))
                .catch(() =>
                  setImportError("The example could not be loaded."),
                );
            }}
          >
            Load Observatory example
          </button>
          <label className="button button-outline admin-file-button">
            Import JSON file
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                void importDocument(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
          <button className="button button-outline" onClick={() => open(null)}>
            Start blank
          </button>
        </div>
        {importError && (
          <p className="admin-field-error" role="alert">
            {importError}
          </p>
        )}
      </section>
      <h2>Saved cases</h2>
      <div className="leaderboard-surface admin-filters">
        <label>
          Search{" "}
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label>
          Status{" "}
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            {["all", "draft", "published", "archived"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Difficulty{" "}
          <select
            aria-label="Difficulty"
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value);
              setPage(0);
            }}
          >
            {["all", "Beginner", "Intermediate", "Advanced", "Expert"].map(
              (s) => (
                <option key={s}>{s}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Sort{" "}
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="updated">Updated</option>
            <option value="created">Creation order</option>
          </select>
        </label>
      </div>
      <div className="admin-list" aria-label="Saved cases">
        {catalog.items.map((c) => (
          <button
            className="leaderboard-surface admin-list-item"
            key={c.id}
            onClick={() => void openExisting(c.id)}
            aria-current={selected?.id === c.id ? "true" : undefined}
          >
            <span className="admin-list-copy">
              <strong>{c.title || c.slug}</strong>
              <span>{c.description}</span>
            </span>
            <span className="admin-list-tags">
              <span className={"admin-status admin-status-" + c.status}>
                {c.status}
              </span>
              <span>{c.difficulty}</span>
              <span className="admin-open-label">
                {opening === c.id ? "Loading…" : "Open case"}
              </span>
            </span>
          </button>
        ))}
        {!catalog.items.length && (
          <p className="admin-empty" role="status">
            No matching cases.
          </p>
        )}
      </div>
      {catalogError && (
        <p role="alert">
          {catalogError}{" "}
          <button onClick={() => setCatalogRevision((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      <div className="leaderboard-pagination">
        {page > 0 && (
          <button onClick={() => setPage(page - 1)}>Previous</button>
        )}{" "}
        Page {page + 1} · {catalog.total} cases {catalogLoading && "· Loading…"}{" "}
        {catalog.total > (page + 1) * 10 && (
          <button onClick={() => setPage(page + 1)}>Next</button>
        )}
      </div>
      <section
        ref={editorSection}
        className="leaderboard-surface admin-editor"
        tabIndex={-1}
        inert={Boolean(opening)}
      >
        <div>
          <span className="micro-label">Step 1 · Case details</span>
          <h2>{selected ? "Edit " + selected.slug : "Review your draft"}</h2>
          <p className="admin-help">
            Edit the story detectives will see. The case stays private until you
            publish it.
          </p>
        </div>
        {selected && (
          <VersionHistory
            key={selected.id + ":" + selected.updated_at}
            caseId={selected.id}
            onCopy={(value) => {
              setDoc(value);
              setTables(JSON.stringify(value.tables, null, 2));
              setObjectives(JSON.stringify(value.objectives, null, 2));
              setValidationErrors([]);
              setMessage(
                "Version copied into the editor. Save the draft to keep these changes.",
              );
            }}
          />
        )}
        {validationErrors.length > 0 && (
          <div
            ref={issueSummary}
            className="admin-issue-summary"
            role="alert"
            tabIndex={-1}
          >
            <strong>Validation needs attention</strong>
            <ul>
              {validationErrors.map((issue) => (
                <li key={issue}>
                  <a href={"#admin-section-" + issueSection(issue)}>{issue}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div
          className="admin-metadata"
          id="admin-section-metadata"
          tabIndex={-1}
        >
          <label>
            Case URL name
            <input
              value={slug}
              disabled={!!selected}
              {...errorProps("slug", slugError || undefined)}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugError("");
              }}
            />
            {inlineError("slug", slugError || undefined)}
            <small className="admin-help">
              Used in the case link. Use lowercase letters, numbers and hyphens.
            </small>
          </label>
          {(["title", "description", "briefing", "cover"] as const).map(
            (key) => (
              <label key={key}>
                {
                  {
                    title: "Case title",
                    description: "Short description",
                    briefing: "Incident briefing",
                    cover: "Cover image path (optional)",
                  }[key]
                }
                <textarea
                  value={doc[key]}
                  {...errorProps(key, fieldError(key, doc[key]))}
                  onChange={(e) => {
                    setDoc({ ...doc, [key]: e.target.value });
                    if (key === "title" && !selected) {
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-|-$/g, "")
                          .slice(0, 64),
                      );
                    }
                  }}
                />
                {inlineError(key, fieldError(key, doc[key]))}
              </label>
            ),
          )}
          <label>
            Difficulty{" "}
            <select
              value={doc.difficulty}
              {...errorProps(
                "difficulty",
                fieldError("difficulty", doc.difficulty),
              )}
              onChange={(e) =>
                setDoc({
                  ...doc,
                  difficulty: e.target.value as CaseDocument["difficulty"],
                })
              }
            >
              {["Beginner", "Intermediate", "Advanced", "Expert"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {inlineError(
              "difficulty",
              fieldError("difficulty", doc.difficulty),
            )}
          </label>
          <label>
            Minutes{" "}
            <input
              type="number"
              value={doc.minutes}
              {...errorProps("minutes", fieldError("minutes", doc.minutes))}
              onChange={(e) =>
                setDoc({ ...doc, minutes: Number(e.target.value) })
              }
            />
            {inlineError("minutes", fieldError("minutes", doc.minutes))}
          </label>
          {(["name", "occupation", "cause"] as const).map((key) => (
            <label key={key}>
              Victim {key}
              <input
                value={doc.victim[key]}
                {...errorProps(
                  "victim-" + key,
                  fieldError("victim-" + key, doc.victim[key]),
                )}
                onChange={(e) =>
                  setDoc({
                    ...doc,
                    victim: { ...doc.victim, [key]: e.target.value },
                  })
                }
              />
              {inlineError(
                "victim-" + key,
                fieldError("victim-" + key, doc.victim[key]),
              )}
            </label>
          ))}
          {(["location", "date"] as const).map((key) => (
            <label key={key}>
              Incident {key}
              <input
                value={doc.incident[key]}
                {...errorProps(
                  "incident-" + key,
                  fieldError("incident-" + key, doc.incident[key]),
                )}
                onChange={(e) =>
                  setDoc({
                    ...doc,
                    incident: { ...doc.incident, [key]: e.target.value },
                  })
                }
              />
              {inlineError(
                "incident-" + key,
                fieldError("incident-" + key, doc.incident[key]),
              )}
            </label>
          ))}
        </div>
        <details
          ref={datasetDetails}
          id="admin-section-dataset"
          className="admin-advanced"
        >
          <summary>Step 2 · Edit evidence and database tables</summary>
          {visualTables ? (
            <DatasetBuilder
              tables={visualTables}
              errors={validationErrors}
              onChange={(items) => setTables(JSON.stringify(items, null, 2))}
            />
          ) : (
            <p role="alert">Correct the dataset in Advanced JSON below.</p>
          )}
        </details>
        <details
          ref={objectiveDetails}
          id="admin-section-objectives"
          className="admin-advanced"
        >
          <summary>Step 3 · Edit objectives and hints</summary>
          {visualObjectives ? (
            <ObjectiveBuilder
              objectives={visualObjectives}
              errors={validationErrors}
              onChange={(items) =>
                setObjectives(JSON.stringify(items, null, 2))
              }
            />
          ) : (
            <p role="alert">Correct the objectives in Advanced JSON below.</p>
          )}
        </details>
        <details
          ref={jsonDetails}
          id="admin-section-json"
          className="admin-advanced"
        >
          <summary>Advanced JSON</summary>
          <p className="admin-help">
            Optional text editor for the same data shown in the forms above.
          </p>
          <label>
            SQL dataset (JSON)
            <textarea
              className="admin-code"
              value={tables}
              onChange={(e) => setTables(e.target.value)}
            />
          </label>
          <button className="button button-outline" onClick={insertExample}>
            Insert example structure
          </button>
          <label>
            Objectives and hints (JSON)
            <textarea
              className="admin-code"
              value={objectives}
              onChange={(e) => setObjectives(e.target.value)}
            />
          </label>
        </details>
        <div className="admin-review">
          <span className="micro-label">Step 4 · Check and publish</span>
          <p className="admin-help">
            Test the dataset, save your draft, then publish the saved version
            when it appears in Saved cases.
          </p>
        </div>
        <div className="admin-actions">
          <button
            className="button button-outline"
            disabled={testing}
            onClick={() => void preview()}
          >
            {testing ? "Testing dataset…" : "Validate and test dataset"}
          </button>
          <button
            className="button button-primary"
            disabled={pending}
            onClick={() => act(selected ? "edit" : "create")}
          >
            Save draft
          </button>
          {selected && (
            <>
              {selected.status !== "archived" && (
                <button disabled={pending} onClick={() => act("publish")}>
                  Publish saved version
                </button>
              )}
              {selected.status === "published" && (
                <button disabled={pending} onClick={() => act("unpublish")}>
                  Unpublish
                </button>
              )}
              <button
                disabled={pending}
                onClick={() =>
                  act(selected.status === "archived" ? "restore" : "archive")
                }
              >
                {selected.status === "archived" ? "Restore" : "Archive"}
              </button>
            </>
          )}
        </div>
        <p className="admin-action-feedback" role="status">
          {message}
        </p>
      </section>
    </>
  );
}

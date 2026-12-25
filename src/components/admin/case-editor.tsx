"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { manageCase } from "@/app/admin/actions";
import {
  emptyDocument,
  validateDocument,
  type CaseDocument,
  type DatasetTable,
  type ManagedObjective,
} from "@/lib/managed-case";
import { BrowserSqlEngine } from "@/lib/sql/engine";
import { DatasetBuilder, ObjectiveBuilder } from "./content-builders";
import observatoryExample from "../../../docs/examples/observatory-case.json";

type RecordItem = {
  id: string;
  slug: string;
  status: string;
  document: CaseDocument;
  created_at: string;
  updated_at: string;
};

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

export function AdminCases({ cases }: { cases: RecordItem[] }) {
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

  function open(item: RecordItem | null) {
    const value = item?.document ?? emptyDocument();
    setSelected(item);
    setDoc(value);
    setSlug(item?.slug ?? "");
    setTables(JSON.stringify(value.tables, null, 2));
    setObjectives(JSON.stringify(value.objectives, null, 2));
    setMessage("");
    setValidationErrors([]);
    setSlugError("");
    setImportError("");
    focusEditor();
  }
  function documentValue(): CaseDocument {
    return {
      ...doc,
      tables: JSON.parse(tables),
      objectives: JSON.parse(objectives),
    };
  }
  let visualTables: DatasetTable[] | null = null;
  let visualObjectives: ManagedObjective[] | null = null;
  try {
    const parsedTables: unknown = JSON.parse(tables);
    const parsedObjectives: unknown = JSON.parse(objectives);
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
      visualTables = parsedTables as DatasetTable[];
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
      visualObjectives = parsedObjectives as ManagedObjective[];
  } catch {
    /* Raw JSON can be corrected in the advanced editor. */
  }
  function act(action: string) {
    setValidationErrors([]);
    setSlugError("");
    let value: CaseDocument;
    try {
      value = documentValue();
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
        if (action === "create" && result.id) {
          const now = new Date().toISOString();
          setSelected({
            id: result.id,
            slug,
            document: value,
            status: "draft",
            created_at: now,
            updated_at: now,
          });
          setMessage("Draft saved. You can now publish the saved version.");
        } else if (selected) {
          const status =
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
  const filtered = cases
    .filter(
      (c) =>
        (c.slug + " " + c.document.title)
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (status === "all" || c.status === status) &&
        (difficulty === "all" || c.document.difficulty === difficulty),
    )
    .sort((a, b) =>
      sort === "created"
        ? b.created_at.localeCompare(a.created_at)
        : b.updated_at.localeCompare(a.updated_at),
    );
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
            onClick={() => loadDocument(observatoryExample as CaseDocument)}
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
        {filtered.slice(page * 10, page * 10 + 10).map((c) => (
          <button
            className="leaderboard-surface admin-list-item"
            key={c.id}
            onClick={() => open(c)}
            aria-current={selected?.id === c.id ? "true" : undefined}
          >
            <span className="admin-list-copy">
              <strong>{c.document.title || c.slug}</strong>
              <span>{c.document.description}</span>
            </span>
            <span className="admin-list-tags">
              <span className={"admin-status admin-status-" + c.status}>
                {c.status}
              </span>
              <span>{c.document.difficulty}</span>
              <span className="admin-open-label">Open case</span>
            </span>
          </button>
        ))}
        {!filtered.length && (
          <p className="admin-empty" role="status">
            No matching cases.
          </p>
        )}
      </div>
      <div className="leaderboard-pagination">
        {page > 0 && (
          <button onClick={() => setPage(page - 1)}>Previous</button>
        )}{" "}
        Page {page + 1}{" "}
        {filtered.length > (page + 1) * 10 && (
          <button onClick={() => setPage(page + 1)}>Next</button>
        )}
      </div>
      <section
        ref={editorSection}
        className="leaderboard-surface admin-editor"
        tabIndex={-1}
      >
        <div>
          <span className="micro-label">Step 1 · Case details</span>
          <h2>{selected ? "Edit " + selected.slug : "Review your draft"}</h2>
          <p className="admin-help">
            Edit the story detectives will see. The case stays private until you
            publish it.
          </p>
        </div>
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

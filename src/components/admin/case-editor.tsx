"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { manageCase } from "@/app/admin/actions";
import {
  emptyDocument,
  validateDocument,
  type CaseDocument,
} from "@/lib/managed-case";
import { BrowserSqlEngine } from "@/lib/sql/engine";

type RecordItem = {
  id: string;
  slug: string;
  status: string;
  document: CaseDocument;
  created_at: string;
  updated_at: string;
};

export function AdminCases({ cases }: { cases: RecordItem[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [doc, setDoc] = useState<CaseDocument>(emptyDocument);
  const [slug, setSlug] = useState("");
  const [tables, setTables] = useState("[]");
  const [objectives, setObjectives] = useState("[]");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(0);
  const [pending, start] = useTransition();

  function open(item: RecordItem | null) {
    const value = item?.document ?? emptyDocument();
    setSelected(item);
    setDoc(value);
    setSlug(item?.slug ?? "");
    setTables(JSON.stringify(value.tables, null, 2));
    setObjectives(JSON.stringify(value.objectives, null, 2));
    setMessage("");
  }
  function documentValue(): CaseDocument {
    return {
      ...doc,
      tables: JSON.parse(tables),
      objectives: JSON.parse(objectives),
    };
  }
  function act(action: string) {
    let value: CaseDocument;
    try {
      value = documentValue();
    } catch {
      setMessage("Dataset or objective JSON is invalid.");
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
      if (result.ok) {
        if (action === "create") open(null);
        router.refresh();
      }
    });
  }
  async function preview() {
    let value: CaseDocument;
    try {
      value = documentValue();
    } catch {
      setMessage("Invalid JSON.");
      return;
    }
    const errors = validateDocument(value);
    if (errors.length) {
      setMessage(errors.join(" "));
      return;
    }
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
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="updated">Updated</option>
            <option value="created">Creation order</option>
          </select>
        </label>
        <button className="button button-outline" onClick={() => open(null)}>
          New case
        </button>
      </div>
      <div className="admin-list">
        {filtered.slice(page * 10, page * 10 + 10).map((c) => (
          <button
            className="leaderboard-surface admin-list-item"
            key={c.id}
            onClick={() => open(c)}
          >
            <strong>{c.document.title || c.slug}</strong>
            <span>
              {c.status} · {c.document.difficulty}
            </span>
          </button>
        ))}
        {!filtered.length && <p>No matching cases.</p>}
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
      <section className="leaderboard-surface admin-editor">
        <h2>{selected ? "Edit " + selected.slug : "Create a draft"}</h2>
        <label>
          Public slug{" "}
          <input
            value={slug}
            disabled={!!selected}
            onChange={(e) => setSlug(e.target.value)}
          />
        </label>
        {(["title", "description", "briefing", "cover"] as const).map((key) => (
          <label key={key}>
            {key}
            <textarea
              value={doc[key]}
              onChange={(e) => setDoc({ ...doc, [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Difficulty{" "}
          <select
            value={doc.difficulty}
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
        </label>
        <label>
          Minutes{" "}
          <input
            type="number"
            value={doc.minutes}
            onChange={(e) =>
              setDoc({ ...doc, minutes: Number(e.target.value) })
            }
          />
        </label>
        {(["name", "occupation", "cause"] as const).map((key) => (
          <label key={key}>
            Victim {key}
            <input
              value={doc.victim[key]}
              onChange={(e) =>
                setDoc({
                  ...doc,
                  victim: { ...doc.victim, [key]: e.target.value },
                })
              }
            />
          </label>
        ))}
        {(["location", "date"] as const).map((key) => (
          <label key={key}>
            Incident {key}
            <input
              value={doc.incident[key]}
              onChange={(e) =>
                setDoc({
                  ...doc,
                  incident: { ...doc.incident, [key]: e.target.value },
                })
              }
            />
          </label>
        ))}
        <label>
          Dataset tables, columns, rows and relationships (JSON)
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
          Objectives, dependencies, expected results and three hints (JSON)
          <textarea
            className="admin-code"
            value={objectives}
            onChange={(e) => setObjectives(e.target.value)}
          />
        </label>
        <div className="admin-actions">
          <button
            className="button button-outline"
            onClick={() => void preview()}
          >
            Validate and test dataset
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
        <p role="status">{message}</p>
      </section>
    </>
  );
}

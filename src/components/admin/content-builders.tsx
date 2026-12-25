"use client";

import type {
  DatasetTable,
  ManagedObjective,
  ColumnType,
  SeedCell,
} from "@/lib/managed-case";

const columnTypes: ColumnType[] = [
  "VARCHAR",
  "INTEGER",
  "DOUBLE",
  "BOOLEAN",
  "TIMESTAMP",
];
function cellValue(value: string, type: string): SeedCell {
  if (value === "") return null;
  if (type === "INTEGER" || type === "DOUBLE" || type === "number")
    return Number(value);
  if (type === "BOOLEAN" || type === "boolean") return value === "true";
  return value;
}

export function DatasetBuilder({
  tables,
  onChange,
  errors = [],
}: {
  tables: DatasetTable[];
  onChange: (tables: DatasetTable[]) => void;
  errors?: string[];
}) {
  function update(index: number, table: DatasetTable) {
    onChange(tables.map((t, i) => (i === index ? table : t)));
  }
  return (
    <div className="admin-builder">
      <p className="admin-help">
        A table holds records such as suspects or evidence. Add columns, then
        enter the rows players can query.
      </p>
      {tables.map((table, i) => (
        <fieldset
          key={i}
          aria-describedby={
            errors.some((e) => e.endsWith(" " + table.name)) && table.name
              ? "table-errors-" + i
              : undefined
          }
        >
          <legend>Table {i + 1}</legend>
          {table.name && errors.some((e) => e.endsWith(" " + table.name)) && (
            <ul id={"table-errors-" + i} className="admin-field-error">
              {errors
                .filter((e) => e.endsWith(" " + table.name))
                .map((e) => (
                  <li key={e}>{e}</li>
                ))}
            </ul>
          )}
          <label>
            Table name{" "}
            <input
              value={table.name}
              onChange={(e) => update(i, { ...table, name: e.target.value })}
            />
          </label>
          <h3>Columns</h3>
          {table.columns.map((column, j) => (
            <div className="builder-row" key={j}>
              <label>
                Column name{" "}
                <input
                  value={column.name}
                  onChange={(e) =>
                    update(i, {
                      ...table,
                      columns: table.columns.map((c, k) =>
                        k === j ? { ...c, name: e.target.value } : c,
                      ),
                    })
                  }
                />
              </label>
              <label>
                Data type{" "}
                <select
                  value={column.type}
                  onChange={(e) =>
                    update(i, {
                      ...table,
                      columns: table.columns.map((c, k) =>
                        k === j
                          ? { ...c, type: e.target.value as ColumnType }
                          : c,
                      ),
                    })
                  }
                >
                  {columnTypes.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() =>
                  update(i, {
                    ...table,
                    columns: table.columns.filter((_, k) => k !== j),
                    rows: table.rows.map((r) => r.filter((_, k) => k !== j)),
                  })
                }
              >
                Remove column
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update(i, {
                ...table,
                columns: [...table.columns, { name: "", type: "VARCHAR" }],
                rows: table.rows.map((r) => [...r, null]),
              })
            }
          >
            Add column
          </button>
          <h3>Records</h3>
          {table.rows.map((row, j) => (
            <div className="builder-record" key={j}>
              <h4>Record {j + 1}</h4>
              <div className="builder-row">
                {table.columns.map((column, k) => (
                  <label key={k}>
                    {column.name || "Column " + (k + 1)}
                    <input
                      value={String(row[k] ?? "")}
                      onChange={(e) =>
                        update(i, {
                          ...table,
                          rows: table.rows.map((r, n) =>
                            n === j
                              ? r.map((v, m) =>
                                  m === k
                                    ? cellValue(e.target.value, column.type)
                                    : v,
                                )
                              : r,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    update(i, {
                      ...table,
                      rows: table.rows.filter((_, n) => n !== j),
                    })
                  }
                >
                  Remove row
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update(i, {
                ...table,
                rows: [...table.rows, table.columns.map(() => null)],
              })
            }
          >
            Add record
          </button>
          <details>
            <summary>Relationships between tables</summary>
            {table.references.map((ref, j) => (
              <div className="builder-row" key={j}>
                {(["column", "table", "target"] as const).map((key) => (
                  <label key={key}>
                    {key === "column"
                      ? "Local column"
                      : key === "table"
                        ? "Related table"
                        : "Related column"}
                    <input
                      value={ref[key]}
                      onChange={(e) =>
                        update(i, {
                          ...table,
                          references: table.references.map((r, n) =>
                            n === j ? { ...r, [key]: e.target.value } : r,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    update(i, {
                      ...table,
                      references: table.references.filter((_, n) => n !== j),
                    })
                  }
                >
                  Remove link
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                update(i, {
                  ...table,
                  references: [
                    ...table.references,
                    { column: "", table: "", target: "" },
                  ],
                })
              }
            >
              Add relationship
            </button>
          </details>
          <button
            type="button"
            onClick={() => onChange(tables.filter((_, n) => n !== i))}
          >
            Remove table
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...tables,
            {
              name: "",
              columns: [{ name: "", type: "VARCHAR" }],
              rows: [],
              references: [],
            },
          ])
        }
      >
        Add table
      </button>
    </div>
  );
}

export function ObjectiveBuilder({
  objectives,
  onChange,
  errors = [],
}: {
  objectives: ManagedObjective[];
  onChange: (items: ManagedObjective[]) => void;
  errors?: string[];
}) {
  function update(index: number, objective: ManagedObjective) {
    onChange(objectives.map((o, i) => (i === index ? objective : o)));
  }
  return (
    <div className="admin-builder">
      <p className="admin-help">
        Each objective describes a discovery. Add the expected answer and three
        hints in increasing detail.
      </p>
      {objectives.map((o, i) => (
        <fieldset
          key={i}
          aria-describedby={
            errors.some((e) => e.endsWith(" " + o.id)) && o.id
              ? "objective-errors-" + i
              : undefined
          }
        >
          <legend>Objective {i + 1}</legend>
          {o.id && errors.some((e) => e.endsWith(" " + o.id)) && (
            <ul id={"objective-errors-" + i} className="admin-field-error">
              {errors
                .filter((e) => e.endsWith(" " + o.id))
                .map((e) => (
                  <li key={e}>{e}</li>
                ))}
            </ul>
          )}
          {(["id", "title", "description", "instructions"] as const).map(
            (key) => (
              <label key={key}>
                {
                  {
                    id: "Internal ID",
                    title: "Objective title",
                    description: "Description",
                    instructions: "Instructions for the player",
                  }[key]
                }
                <input
                  value={o[key]}
                  onChange={(e) => update(i, { ...o, [key]: e.target.value })}
                />
              </label>
            ),
          )}
          <label>
            Unlock after
            <select
              multiple
              value={o.requires}
              onChange={(e) =>
                update(i, {
                  ...o,
                  requires: Array.from(
                    e.target.selectedOptions,
                    (option) => option.value,
                  ),
                })
              }
            >
              {objectives.slice(0, i).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title || x.id}
                </option>
              ))}
            </select>
            <small>
              Leave empty for the first objective. Use Ctrl or Command to select
              multiple.
            </small>
          </label>
          <h3>Expected query result</h3>
          {o.expected.columns.map((c, j) => (
            <div className="builder-row" key={j}>
              <label>
                Column name{" "}
                <input
                  value={c.name}
                  onChange={(e) =>
                    update(i, {
                      ...o,
                      expected: {
                        ...o.expected,
                        columns: o.expected.columns.map((v, k) =>
                          k === j ? { ...v, name: e.target.value } : v,
                        ),
                      },
                    })
                  }
                />
              </label>
              <label>
                Type{" "}
                <select
                  value={c.kind}
                  onChange={(e) =>
                    update(i, {
                      ...o,
                      expected: {
                        ...o.expected,
                        columns: o.expected.columns.map((v, k) =>
                          k === j
                            ? { ...v, kind: e.target.value as typeof c.kind }
                            : v,
                        ),
                      },
                    })
                  }
                >
                  {["text", "number", "boolean", "timestamp"].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() =>
                  update(i, {
                    ...o,
                    expected: {
                      columns: o.expected.columns.filter((_, k) => k !== j),
                      rows: o.expected.rows.map((r) =>
                        r.filter((_, k) => k !== j),
                      ),
                    },
                  })
                }
              >
                Remove column
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update(i, {
                ...o,
                expected: {
                  columns: [...o.expected.columns, { name: "", kind: "text" }],
                  rows: o.expected.rows.map((r) => [...r, null]),
                },
              })
            }
          >
            Add answer column
          </button>
          {o.expected.rows.map((r, j) => (
            <div className="builder-row" key={j}>
              {o.expected.columns.map((c, k) => (
                <label key={k}>
                  {c.name || "Answer " + (k + 1)}
                  <input
                    value={String(r[k] ?? "")}
                    onChange={(e) =>
                      update(i, {
                        ...o,
                        expected: {
                          ...o.expected,
                          rows: o.expected.rows.map((row, n) =>
                            n === j
                              ? row.map((v, m) =>
                                  m === k
                                    ? cellValue(e.target.value, c.kind)
                                    : v,
                                )
                              : row,
                          ),
                        },
                      })
                    }
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() =>
                  update(i, {
                    ...o,
                    expected: {
                      ...o.expected,
                      rows: o.expected.rows.filter((_, n) => n !== j),
                    },
                  })
                }
              >
                Remove answer
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update(i, {
                ...o,
                expected: {
                  ...o.expected,
                  rows: [
                    ...o.expected.rows,
                    o.expected.columns.map(() => null),
                  ],
                },
              })
            }
          >
            Add answer row
          </button>
          <h3>Progressive hints</h3>
          {o.hints.map((h, j) => (
            <div className="builder-hint" key={j}>
              <h4>Hint {h.level}</h4>
              <label>
                Hint {h.level} title{" "}
                <input
                  value={h.title}
                  onChange={(e) =>
                    update(i, {
                      ...o,
                      hints: o.hints.map((v, k) =>
                        k === j ? { ...v, title: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
              <label>
                Hint {h.level} guidance{" "}
                <textarea
                  value={h.content}
                  onChange={(e) =>
                    update(i, {
                      ...o,
                      hints: o.hints.map((v, k) =>
                        k === j ? { ...v, content: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              onChange(
                objectives
                  .filter((_, n) => n !== i)
                  .map((x) => ({
                    ...x,
                    requires: x.requires.filter((id) => id !== o.id),
                  })),
              )
            }
          >
            Remove objective
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...objectives,
            {
              id: "objective_" + (objectives.length + 1),
              title: "",
              description: "",
              instructions: "",
              requires: objectives.length
                ? [objectives[objectives.length - 1].id]
                : [],
              expected: {
                columns: [{ name: "name", kind: "text" }],
                rows: [[null]],
              },
              hints: [1, 2, 3].map((level) => ({
                level,
                title: "",
                content: "",
              })),
            },
          ])
        }
      >
        Add objective
      </button>
    </div>
  );
}

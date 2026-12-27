import { performance } from "node:perf_hooks";

function fixture(rows) {
  return {
    title: "Observatory",
    description: "A fictional investigation",
    briefing: "Incident details",
    difficulty: "Beginner",
    minutes: 25,
    cover: "",
    victim: { name: "Morgan", occupation: "Technician", cause: "Unknown" },
    incident: { location: "Observatory", date: "2026-01-01" },
    tables: [
      {
        name: "records",
        columns: [{ name: "label", type: "VARCHAR" }],
        references: [],
        rows: Array.from({ length: rows }, (_, i) => [
          "Record " + i + " ".repeat(40),
        ]),
      },
    ],
    objectives: [
      {
        id: "find",
        title: "Find a record",
        description: "Inspect records",
        instructions: "Select label",
        requires: [],
        expected: {
          columns: [{ name: "label", kind: "text" }],
          rows: [["Record 1"]],
        },
        hints: [1, 2, 3].map((level) => ({
          level,
          title: "Hint",
          content: "Private hint",
        })),
      },
    ],
  };
}
function measure(value) {
  let stringifyMs = 0,
    parseMs = 0,
    bytes = 0;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const json = JSON.stringify(value);
    const encoded = performance.now();
    JSON.parse(json);
    const parsed = performance.now();
    stringifyMs += encoded - start;
    parseMs += parsed - encoded;
    bytes = Buffer.byteLength(json);
  }
  return {
    bytes,
    stringifyMs: +(stringifyMs / 5).toFixed(2),
    parseMs: +(parseMs / 5).toFixed(2),
  };
}
for (const rows of [20, 1000]) {
  const docs = Array.from({ length: 20 }, () => fixture(rows));
  const publicDoc = (d) => ({
    ...d,
    objectives: d.objectives.map((objective) => {
      const { expected, hints, ...rest } = objective;
      void expected;
      return { ...rest, hints: hints.map(({ level }) => ({ level })) };
    }),
  });
  const oldCatalog = docs.map((d, i) => ({
    version_id: String(i),
    slug: "case-" + i,
    document: publicDoc(d),
  }));
  const newCatalog = docs.map((d, i) => ({
    version_id: String(i),
    slug: "case-" + i,
    title: d.title,
    description: d.description,
    difficulty: d.difficulty,
    minutes: d.minutes,
    evidence_count: d.tables.length,
  }));
  const admin = docs.map((document, i) => ({
    id: String(i),
    slug: "case-" + i,
    status: "published",
    document,
  }));
  const summaries = admin.slice(0, 10).map(({ document, ...row }) => ({
    ...row,
    title: document.title,
    description: document.description,
    difficulty: document.difficulty,
  }));
  const history = docs.map((document, i) => ({
    id: String(i),
    version: i + 1,
    created_at: "2026-01-01",
    document,
  }));
  console.log(
    JSON.stringify({
      rowsPerCase: rows,
      cases: 20,
      catalog: {
        before: measure(oldCatalog),
        after: measure(newCatalog),
        requests: [1, 1],
      },
      admin: {
        before: measure(admin),
        after: measure({ items: summaries, total: 20 }),
        requests: [1, 1],
      },
      history: {
        before: measure(history),
        after: measure(
          history.map(({ id, version, created_at }) => ({
            id,
            version,
            created_at,
          })),
        ),
        requests: [1, 1],
      },
    }),
  );
}

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { EditorState, Compartment } = require("@codemirror/state");
const { sql } = require("@codemirror/lang-sql");
const sqlRequire = createRequire(require.resolve("@codemirror/lang-sql"));
const { CompletionContext } = sqlRequire("@codemirror/autocomplete");

test("schema reconfiguration preserves a large draft and selection", () => {
  const schema = new Compartment();
  const original = "SELECT * FROM s";
  let state = EditorState.create({
    doc: original,
    extensions: [schema.of(sql({ schema: { suspects: ["name"] } }))],
  });
  const insert = "\n-- draft".repeat(10000);
  state = state.update({
    changes: { from: state.doc.length, insert },
    selection: { anchor: 7 },
  }).state;
  const length = state.doc.length;
  state = state.update({
    effects: schema.reconfigure(sql({ schema: { sightings: ["name"] } })),
  }).state;
  assert.equal(state.doc.length, length);
  assert.equal(state.selection.main.anchor, 7);
  assert.equal(state.doc.sliceString(0, original.length), original);
  const target = original.length;
  const options = state
    .languageDataAt("autocomplete", target)
    .flatMap(
      (source) =>
        source(new CompletionContext(state, target, true))?.options ?? [],
    );
  assert.ok(options.some((option) => option.label === "sightings"));
});

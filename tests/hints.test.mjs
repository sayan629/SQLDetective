import test from "node:test";
import assert from "node:assert/strict";
import { getCaseHints, getObjectiveHints } from "../src/data/hints.ts";
import {
  createHintProgress,
  revealHint,
  revealedHints,
} from "../src/lib/hints/progression.ts";

const cases = [
  [
    "silent-platform",
    "silent-office-access",
    "silent-office-evidence",
    "silent-signal-trail",
  ],
  ["harbor", "harbor-pier-access", "harbor-cargo-trail", "harbor-gate-record"],
];

test("all six objectives have three distinct, ordered hints with useful content", () => {
  const ids = new Set();
  for (const [caseId, ...objectiveIds] of cases) {
    const caseHints = getCaseHints(caseId);
    assert.equal(caseHints.length, 9);
    for (const objectiveId of objectiveIds) {
      const hints = getObjectiveHints(caseHints, objectiveId);
      assert.deepEqual(
        hints.map((hint) => hint.level),
        [1, 2, 3],
      );
      assert.deepEqual(
        hints.map((hint) => hint.revealOrder),
        [1, 2, 3],
      );
      for (const hint of hints) {
        assert.equal(hint.objectiveId, objectiveId);
        assert.equal(hint.caseId, caseId);
        assert.ok(hint.title && hint.content);
        assert.ok(!ids.has(hint.id));
        ids.add(hint.id);
      }
      assert.ok(hints[1].sqlConcept);
      assert.ok(hints[2].exampleQuery);
    }
  }
  assert.equal(ids.size, 18);
});

test("reveal requires an explicit request and prevents skipped or repeated levels", () => {
  const hints = getObjectiveHints(
    getCaseHints("silent-platform"),
    "silent-office-access",
  );
  const initial = createHintProgress("silent-platform");
  assert.equal(revealedHints(initial, hints).length, 0);
  const skip = revealHint(initial, hints, hints[2].id);
  assert.equal(skip.outcome, "out-of-order");
  assert.equal(skip.progress, initial);
  const first = revealHint(initial, hints, hints[0].id);
  assert.equal(first.outcome, "revealed");
  assert.equal(
    revealHint(first.progress, hints, hints[0].id).outcome,
    "already-revealed",
  );
  assert.equal(
    revealHint(first.progress, hints, "missing").outcome,
    "unknown-hint",
  );
  const second = revealHint(first.progress, hints, hints[1].id);
  const third = revealHint(second.progress, hints, hints[2].id);
  assert.deepEqual(
    revealedHints(third.progress, hints).map((hint) => hint.level),
    [1, 2, 3],
  );
  assert.equal(third.progress.revealedHintIds.length, 3);
});

test("switching objectives preserves separate hint histories and session total", () => {
  const caseHints = getCaseHints("harbor");
  const firstHints = getObjectiveHints(caseHints, "harbor-pier-access");
  const secondHints = getObjectiveHints(caseHints, "harbor-cargo-trail");
  let progress = createHintProgress("harbor");
  progress = revealHint(progress, firstHints, firstHints[0].id).progress;
  progress = revealHint(progress, secondHints, secondHints[0].id).progress;
  assert.deepEqual(
    revealedHints(progress, firstHints).map((hint) => hint.level),
    [1],
  );
  assert.deepEqual(
    revealedHints(progress, secondHints).map((hint) => hint.level),
    [1],
  );
  assert.equal(progress.revealedHintIds.length, 2);
  assert.equal(
    revealHint(progress, firstHints, secondHints[1].id).outcome,
    "unknown-hint",
  );
  assert.equal(
    revealHint(
      progress,
      firstHints,
      getObjectiveHints(
        getCaseHints("silent-platform"),
        "silent-office-access",
      )[0].id,
    ).outcome,
    "unknown-hint",
  );
});

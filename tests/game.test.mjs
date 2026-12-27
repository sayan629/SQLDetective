import test from "node:test";
import assert from "node:assert/strict";
import { getCaseObjectives } from "../src/data/objectives.ts";
import { achievementCatalog } from "../src/data/achievements.ts";
import { getCaseHints, getObjectiveHints } from "../src/data/hints.ts";
import {
  calculateCaseScore,
  calculateObjectiveXp,
} from "../src/lib/game/scoring.ts";
import { levelForXp, rankForLevel } from "../src/lib/game/levels.ts";
import {
  caseSession,
  achievementStates,
  createGameSession,
  recordHintReveal,
  recordObjectiveSubmission,
  recordSqlAttempt,
  totalXp,
} from "../src/lib/game/session.ts";

const metrics = {
  sqlAttempts: 0,
  successfulQueries: 0,
  uniqueQueries: [],
  joinQueries: 0,
  validationAttempts: 0,
  attemptsByObjective: {},
};
const resultFor = (objective) => ({
  columns: objective.expected.columns.map((item) => ({
    name: item.name,
    type: item.kind === "number" ? "Int64" : "Utf8",
  })),
  rows: objective.expected.rows,
  truncated: false,
  rowLimit: 500,
});
test("achievement catalog has unique IDs, icons, and explicit criteria", () => {
  assert.equal(achievementCatalog.length, 8);
  assert.equal(
    new Set(achievementCatalog.map((item) => item.id)).size,
    achievementCatalog.length,
  );
  for (const item of achievementCatalog) {
    assert.ok(item.name && item.description && item.icon);
    assert.ok(item.criterion.kind);
  }
  assert.equal(
    achievementStates(createGameSession()).filter((item) => item.unlocked)
      .length,
    0,
  );
});
function solveCase(initial, caseId) {
  const objectives = getCaseObjectives(caseId);
  let state = initial;
  for (const objective of objectives) {
    state = recordObjectiveSubmission(
      state,
      objective,
      objectives,
      resultFor(objective),
    ).state;
  }
  return state;
}

test("case score is capped at 1,000 with transparent, gentle deductions", () => {
  assert.deepEqual(calculateCaseScore(3, 3, 0, metrics, true), {
    objectives: 600,
    hints: 150,
    queryEfficiency: 150,
    completion: 100,
    total: 1000,
  });
  const explored = { ...metrics, sqlAttempts: 99 };
  assert.equal(
    calculateCaseScore(3, 3, 0, explored, true).total,
    1000,
    "ordinary exploration does not reduce score",
  );
  const checked = { ...metrics, validationAttempts: 9 };
  assert.deepEqual(calculateCaseScore(3, 3, 3, checked, true), {
    objectives: 600,
    hints: 120,
    queryEfficiency: 120,
    completion: 100,
    total: 940,
  });
  assert.equal(
    calculateCaseScore(3, 3, 99, { ...metrics, validationAttempts: 99 }, true)
      .total,
    850,
  );
  assert.equal(calculateCaseScore(3, 2, 0, metrics, false).total, 700);
});

test("objective XP rewards completion, no hints, focused checks, and first-try accuracy", () => {
  assert.equal(calculateObjectiveXp(0, 1), 165);
  assert.equal(calculateObjectiveXp(1, 1), 140);
  assert.equal(calculateObjectiveXp(0, 2), 145);
  assert.equal(calculateObjectiveXp(2, 4), 100);
});

test("levels use cumulative XP and rank boundaries", () => {
  assert.deepEqual(
    [0, 249, 250, 1249, 1250, 2500, 5000, 8750, 12500].map(
      (xp) => levelForXp(xp).level,
    ),
    [1, 1, 2, 5, 6, 11, 21, 36, 51],
  );
  assert.deepEqual([1, 6, 11, 21, 36, 51].map(rankForLevel), [
    "Rookie Detective",
    "Junior Investigator",
    "Senior Detective",
    "Special Investigator",
    "Master Detective",
    "Legendary Detective",
  ]);
  assert.equal(levelForXp(695).xpToNextLevel, 55);
});

test("objective progression awards XP once and completes a perfect case", () => {
  const objectives = getCaseObjectives("silent-platform");
  const initial = createGameSession();
  const locked = recordObjectiveSubmission(
    initial,
    objectives[1],
    objectives,
    resultFor(objectives[1]),
  );
  assert.equal(locked.feedback.outcome, "locked");
  assert.equal(locked.state, initial);
  const first = recordObjectiveSubmission(
    initial,
    objectives[0],
    objectives,
    resultFor(objectives[0]),
  );
  assert.equal(first.feedback.outcome, "correct");
  assert.equal(totalXp(first.state), 165);
  assert.deepEqual(first.state.unlockedAchievementIds, ["first-discovery"]);
  assert.equal(
    achievementStates(first.state).find(
      (item) => item.achievement.id === "first-discovery",
    ).unlocked,
    true,
  );
  const repeated = recordObjectiveSubmission(
    first.state,
    objectives[0],
    objectives,
    resultFor(objectives[0]),
  );
  assert.equal(repeated.feedback.outcome, "already-completed");
  assert.equal(repeated.state, first.state);
  const solved = solveCase(first.state, "silent-platform");
  const current = caseSession(solved, "silent-platform");
  assert.equal(current.completion.score.total, 1000);
  assert.equal(current.completion.xpEarned, 695);
  assert.equal(totalXp(solved), 695);
  assert.equal(current.metrics.validationAttempts, 3);
  assert.ok(solved.unlockedAchievementIds.includes("first-case-solved"));
  assert.ok(solved.unlockedAchievementIds.includes("no-hints-needed"));
  assert.ok(solved.unlockedAchievementIds.includes("perfect-investigation"));
});

test("hints and incorrect checks affect rewards without changing validation", () => {
  const objectives = getCaseObjectives("silent-platform");
  const hints = getObjectiveHints(
    getCaseHints("silent-platform"),
    objectives[0].id,
  );
  let state = createGameSession();
  for (const hint of hints)
    state = recordHintReveal(state, "silent-platform", hints, hint.id);
  const wrong = { ...resultFor(objectives[0]), rows: [["Wrong", 2]] };
  const miss = recordObjectiveSubmission(
    state,
    objectives[0],
    objectives,
    wrong,
  );
  assert.equal(miss.feedback.outcome, "incorrect");
  assert.equal(totalXp(miss.state), 0);
  const correct = recordObjectiveSubmission(
    miss.state,
    objectives[0],
    objectives,
    resultFor(objectives[0]),
  );
  assert.equal(correct.feedback.outcome, "correct");
  assert.equal(totalXp(correct.state), 120);
  state = solveCase(correct.state, "silent-platform");
  assert.equal(
    caseSession(state, "silent-platform").completion.score.total,
    970,
  );
  assert.equal(state.unlockedAchievementIds.includes("no-hints-needed"), false);
  assert.equal(
    state.unlockedAchievementIds.includes("perfect-investigation"),
    false,
  );
});

test("SQL attempts stay separate from score and cannot award objective badges", () => {
  let state = createGameSession();
  state = recordSqlAttempt(
    state,
    "harbor",
    "SELECT missing FROM suspects",
    false,
  );
  assert.equal(caseSession(state, "harbor").metrics.sqlAttempts, 1);
  for (let index = 1; index <= 10; index++)
    state = recordSqlAttempt(
      state,
      "harbor",
      `SELECT s.name FROM suspects s ${index <= 3 ? "JOIN evidence e ON e.suspect_id=s.id " : ""}WHERE s.id=${index}`,
      true,
    );
  const current = caseSession(state, "harbor");
  assert.equal(current.metrics.sqlAttempts, 11);
  assert.equal(current.metrics.successfulQueries, 10);
  assert.equal(current.metrics.joinQueries, 3);
  assert.equal(state.unlockedAchievementIds.includes("sql-explorer"), false);
  assert.equal(state.unlockedAchievementIds.includes("join-specialist"), false);
  const repeated = recordSqlAttempt(
    state,
    "harbor",
    "SELECT s.name FROM suspects s JOIN evidence e ON e.suspect_id=s.id WHERE s.id=1",
    true,
  );
  assert.equal(caseSession(repeated, "harbor").metrics.joinQueries, 3);
  assert.equal(
    repeated.unlockedAchievementIds.filter((id) => id === "join-specialist")
      .length,
    0,
  );
  assert.equal(calculateCaseScore(3, 3, 0, current.metrics, true).total, 1000);
});

test("two solved cases unlock evidence collector and master investigator once", () => {
  const first = solveCase(createGameSession(), "silent-platform");
  const both = solveCase(first, "harbor");
  assert.ok(both.unlockedAchievementIds.includes("evidence-collector"));
  assert.ok(both.unlockedAchievementIds.includes("master-investigator"));
  assert.equal(
    both.unlockedAchievementIds.length,
    new Set(both.unlockedAchievementIds).size,
  );
  assert.equal(totalXp(both), 1390);
});

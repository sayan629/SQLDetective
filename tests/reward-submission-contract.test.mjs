import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  achievementCatalog,
  builtinJoinObjectiveIds,
} from "../src/data/achievements.ts";
import {
  createGameSession,
  recordObjectiveSubmission,
  recordSqlAttempt,
} from "../src/lib/game/session.ts";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/202612250004_authoritative_reward_submission.sql",
    import.meta.url,
  ),
  "utf8",
);

test("reward migration declares the protected submission and deletion contracts", () => {
  assert.match(
    migration,
    /create function public\.submit_verified_objective_result\(/,
  );
  assert.match(
    migration,
    /grant execute on function public\.submit_verified_objective_result\([\s\S]*?to authenticated;/,
  );
  assert.match(
    migration,
    /revoke all on function public\.submit_objective_result\(/,
  );
  assert.match(migration, /on update restrict on delete restrict/);
  assert.match(
    migration,
    /grant execute on function public\.delete_account_data\(uuid\) to service_role/,
  );
  assert.match(migration, /pg_catalog\.sha256\(pg_catalog\.convert_to/);
  assert.match(migration, /request_conflict/);
  assert.match(migration, /interval '24 hours'/);
});

test("ordering reviews reference the case and objective together", () => {
  const schema = readFileSync(
    new URL(
      "../supabase/migrations/202612250002_reward_challenge_schema.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    schema,
    /objective_rules_case_objective_unique\s+unique\s*\(case_id,\s*objective_id\)/i,
  );
  assert.match(
    migration,
    /foreign key\s*\(case_id,\s*objective_id\)\s*references private\.objective_rules\(case_id,\s*objective_id\) on delete restrict/i,
  );
});

test("catalog identifies verified objective and JOIN-designation criteria", () => {
  assert.deepEqual(
    achievementCatalog.find((a) => a.id === "sql-explorer").criterion,
    { kind: "verified-objectives", minimum: 10 },
  );
  assert.deepEqual(
    achievementCatalog.find((a) => a.id === "join-specialist").criterion,
    { kind: "join-designated-objectives", minimum: 3 },
  );
  assert.deepEqual(
    achievementCatalog.find((a) => a.id === "master-investigator").criterion,
    { kind: "cases", minimum: 2 },
  );
  assert.equal(
    new Set(builtinJoinObjectiveIds).size,
    builtinJoinObjectiveIds.length,
  );
});

test("guest previews award objective badges from completions, never SQL telemetry", () => {
  let state = createGameSession();
  for (let i = 0; i < 20; i++)
    state = recordSqlAttempt(
      state,
      "preview",
      `SELECT ${i} FROM x JOIN y ON true`,
      true,
    );
  assert.equal(state.unlockedAchievementIds.includes("sql-explorer"), false);
  assert.equal(state.unlockedAchievementIds.includes("join-specialist"), false);
  const ids = [
    ...builtinJoinObjectiveIds.slice(0, 3),
    ...Array.from({ length: 7 }, (_, i) => `preview-${i}`),
  ];
  const objectives = ids.map((id) => ({
    id,
    caseId: "preview",
    title: id,
    description: id,
    instructions: id,
    difficulty: "Beginner",
    requiredEvidence: [],
    unlocksEvidence: [],
    requiresObjectiveIds: [],
    mandatory: true,
  }));
  const result = { columns: [], rows: [], truncated: false, rowLimit: 500 };
  for (const objective of objectives)
    state = recordObjectiveSubmission(
      state,
      objective,
      objectives,
      result,
      "correct",
    ).state;
  assert.ok(state.unlockedAchievementIds.includes("sql-explorer"));
  assert.ok(state.unlockedAchievementIds.includes("join-specialist"));
  assert.equal(
    state.unlockedAchievementIds.filter((id) => id === "join-specialist")
      .length,
    1,
  );
});

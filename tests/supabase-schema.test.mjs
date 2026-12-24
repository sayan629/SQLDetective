import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/202612220001_phase10.sql", import.meta.url),
  "utf8",
);
const objectives = readFileSync(
  new URL("../src/data/objectives.ts", import.meta.url),
  "utf8",
);

test("every playable objective has a private server validation rule", () => {
  const objectiveIds = [
    ...objectives.matchAll(/id: "((?:silent|harbor)-[a-z-]+)"/g),
  ].map((match) => match[1]);
  assert.equal(objectiveIds.length, 6);
  for (const id of objectiveIds) assert.match(migration, new RegExp(`'${id}'`));
});

test("all user tables have RLS and own-row read policies", () => {
  const tables = [
    "profiles",
    "user_progress",
    "case_progress",
    "objective_progress",
    "user_achievements",
    "investigation_sessions",
    "investigation_queries",
  ];
  for (const table of tables) {
    assert.ok(
      migration.includes(
        `alter table public.${table} enable row level security;`,
      ),
      table,
    );
    assert.match(
      migration,
      new RegExp(
        `create policy ${table}_read_own on public\\.${table} for select to authenticated using`,
      ),
    );
  }
});

test("client roles cannot directly write rewards", () => {
  assert.match(
    migration,
    /revoke all on public\.profiles, public\.user_progress, public\.case_progress/,
  );
  assert.match(
    migration,
    /grant update\(display_name\) on public\.profiles to authenticated/,
  );
  assert.doesNotMatch(
    migration,
    /grant (?:insert|update|delete) on public\.(?:user_progress|case_progress|objective_progress)/i,
  );
  for (const name of [
    "record_query_attempt",
    "reveal_objective_hint",
    "submit_objective_result",
  ]) {
    assert.ok(migration.includes(`create function public.${name}(`));
  }
});

test("reward flow locks progress, checks completion, and caps score", () => {
  assert.match(
    migration,
    /from public\.user_progress where user_id=v_user for update/g,
  );
  assert.match(
    migration,
    /if v_status='completed' then return jsonb_build_object\('outcome','already-completed'\)/,
  );
  assert.match(migration, /score integer check \(score between 0 and 1000\)/);
  assert.match(migration, /jsonb_array_length\(p_rows\) > 500/);
});

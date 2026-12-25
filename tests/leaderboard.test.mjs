import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { leaderboardParams } from "../src/lib/leaderboard.ts";

const sql = readFileSync(
  new URL("../supabase/migrations/202612230001_phase11.sql", import.meta.url),
  "utf8",
);

test("pagination and search inputs are bounded", () => {
  assert.deepEqual(leaderboardParams("  Iris  ", "-1"), {
    search: "Iris",
    page: 1,
  });
  assert.equal(leaderboardParams("x".repeat(100), "2").search.length, 80);
  assert.equal(leaderboardParams("", "2").page, 2);
});

test("ranking projection uses a stable public key and restricted function", () => {
  assert.match(
    sql,
    /order by u.xp desc, coalesce\(c.completed, 0\) desc, p.leaderboard_key/,
  );
  assert.match(sql, /security definer set search_path = ''/);
  assert.match(sql, /revoke all on function public.global_leaderboard/);
  assert.match(sql, /where status = 'completed'/);
  assert.doesNotMatch(sql, /'email'|'user_id'|'internal_id'/);
});

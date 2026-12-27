// Execute the proposed function body as an anonymous block. This never
// installs the migration. Restrict test runs to explicitly generated users.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const files = {
  original:
    "supabase/migrations/202612250004_authoritative_reward_submission.sql",
  candidate: "supabase/migrations/202612250006_cleanup_candidate_selection.sql",
};

export function cleanupBlock(batch = 100, users, version = "candidate") {
  assert.ok(Number.isInteger(batch) && batch >= 0 && batch <= 10000);
  assert.ok(Object.hasOwn(files, version));
  const source = readFileSync(files[version], "utf8");
  const match = source.match(
    /create (?:or replace )?function private\.cleanup_objective_submissions\(p_batch integer default 100\)[\s\S]*?\bas \$\$([\s\S]*?)\$\$;/i,
  );
  assert.ok(match, "Cleanup function body missing");
  let body = match[1].replaceAll(/\bp_batch\b/g, String(batch));
  if (users) {
    assert.ok(users.length > 0);
    for (const user of users) {
      assert.match(
        user,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    }
    const scope =
      "any(array[" + users.map((u) => "'" + u + "'").join(",") + "]::uuid[])";
    const marker =
      version === "candidate"
        ? "where c.expires_at <= clock_timestamp()"
        : "where exists(select 1 from private.objective_challenges c";
    assert.ok(body.includes(marker), "Candidate selection marker missing");
    body = body.replace(
      marker,
      version === "candidate"
        ? "where c.user_id = " +
            scope +
            " and c.expires_at <= clock_timestamp()"
        : "where p.user_id = " +
            scope +
            " and exists(select 1 from private.objective_challenges c",
    );
  }
  const result =
    /return jsonb_build_object\('receipts_deleted',v_receipts,'challenges_deleted',v_challenges\);/;
  assert.match(body, result);
  body = body.replace(
    result,
    "perform set_config('test.cleanup_result',jsonb_build_object('receipts_deleted',v_receipts,'challenges_deleted',v_challenges)::text,true);",
  );
  return "do $cleanup_test$" + body + "$cleanup_test$;";
}

export const cleanupResult = "select current_setting('test.cleanup_result');";

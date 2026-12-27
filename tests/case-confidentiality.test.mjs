import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { managedRuntime } from "../src/lib/managed-runtime.ts";
import { getCaseObjectives } from "../src/data/player-objectives.ts";
import { getCaseHints } from "../src/data/player-hints.ts";
import { getCaseObjectives as privateObjectives } from "../src/data/objectives.ts";
import { getCaseHints as privateHints } from "../src/data/hints.ts";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/202612250001_player_case_projection.sql",
    import.meta.url,
  ),
  "utf8",
);
const example = JSON.parse(
  readFileSync(
    new URL("../docs/examples/observatory-case.json", import.meta.url),
    "utf8",
  ),
);

test("player runtime never includes expected results or hint copy", () => {
  const runtime = managedRuntime("managed-test", example);
  for (const objective of runtime.objectives)
    assert.equal("expected" in objective, false);
  for (const hint of runtime.hints) {
    assert.equal(hint.title, "");
    assert.equal(hint.content, "");
  }
});

test("built-in player metadata excludes answers and hint text", () => {
  for (const id of ["silent-platform", "harbor"]) {
    assert.equal(getCaseObjectives(id).length, 3);
    for (const objective of getCaseObjectives(id))
      assert.equal("expected" in objective, false);
    for (const hint of getCaseHints(id)) {
      assert.equal(hint.content, "");
      assert.equal(hint.exampleQuery, undefined);
    }
    assert.deepEqual(
      getCaseObjectives(id),
      privateObjectives(id).map((objective) => {
        const metadata = { ...objective };
        delete metadata.expected;
        return metadata;
      }),
    );
    assert.deepEqual(
      getCaseHints(id).map(({ id, caseId, objectiveId, level }) => ({
        id,
        caseId,
        objectiveId,
        level,
      })),
      privateHints(id).map(({ id, caseId, objectiveId, level }) => ({
        id,
        caseId,
        objectiveId,
        level,
      })),
    );
  }
});

test("migration projects both public RPCs and limits hint access", () => {
  assert.equal(
    (migration.match(/private\.player_case_document\(v\.document\)/g) ?? [])
      .length,
    2,
  );
  assert.match(
    migration,
    /revoke all on function public\.revealed_managed_hint\(text,text,text\) from public, anon, authenticated/,
  );
  assert.match(
    migration,
    /grant execute on function public\.revealed_managed_hint\(text,text,text\) to authenticated/,
  );
  assert.match(
    migration,
    /op\.user_id = v_user and op\.case_id = p_case_id and op\.objective_id = p_objective_id/,
  );
  assert.match(migration, /between 1 and v_count/);
  assert.match(migration, /p_hint_id is distinct from/);
  assert.match(
    migration,
    /p\.user_id = auth\.uid\(\) and p\.case_id = 'managed-'/,
  );
});

test("managed hint validation precedes progress mutation", () => {
  const reveal = migration.split(
    "create or replace function public.reveal_objective_hint(",
  )[1];
  assert.ok(reveal);
  const lookup = reveal.indexOf("from public.managed_case_versions v");
  const hintCheck = reveal.indexOf("Hint does not exist for this objective");
  const session = reveal.indexOf("private.ensure_case_session(");
  const update = reveal.indexOf("update public.objective_progress");
  assert.ok(
    lookup >= 0 &&
      lookup < hintCheck &&
      hintCheck < session &&
      session < update,
  );
  assert.match(reveal, /p_objective_id = p_case_id \|\| '-' \|\| \(o->>'id'\)/);
  assert.match(
    reveal,
    /p_hint_id = p_objective_id \|\| '-hint-' \|\| \(h->>'level'\)/,
  );
});

test("admin history summaries and selected documents use guarded private reads", () => {
  const actions = readFileSync(
    new URL("../src/app/admin/actions.ts", import.meta.url),
    "utf8",
  );
  const action = actions
    .split("export async function loadAdminCaseVersions(")[1]
    .split("export async function loadAdminCaseVersion(")[0];
  assert.ok(action.indexOf("await requireCaseAdmin()") >= 0);
  assert.ok(
    action.indexOf("if (!client)") <
      action.indexOf('.from("managed_case_versions")'),
  );
  assert.match(action, /\.eq\("case_id", caseId\)/);
  assert.match(action, /\.select\("id,version,created_at"/);
  assert.doesNotMatch(action, /select\("[^"]*document/);
  const detail = actions
    .split("export async function loadAdminCaseVersion(")[1]
    .split("export async function manageCase(")[0];
  assert.ok(
    detail.indexOf("await requireCaseAdmin()") <
      detail.indexOf('.select("document")'),
  );
  assert.match(detail, /\.eq\("case_id", caseId\)/);
  assert.match(detail, /\.eq\("id", versionId\)/);
});

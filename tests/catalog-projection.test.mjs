import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { caseCard, publishedCard } from "../src/lib/case-catalog.ts";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sql = read(
  "supabase/migrations/202612250005_case_loading_projections.sql",
);
const actions = read("src/app/admin/actions.ts");
const player = read("src/lib/supabase/managed-cases.ts");

test("catalog cards contain only card fields", () => {
  const card = publishedCard({
    version_id: "abc",
    slug: "test",
    title: "Test",
    description: "Brief",
    difficulty: "Beginner",
    minutes: 10,
    evidence_count: 2,
    document: { secret: true },
  });
  assert.deepEqual(
    Object.keys(card).sort(),
    [
      "id",
      "title",
      "description",
      "category",
      "difficulty",
      "status",
      "estimatedMinutes",
      "evidenceCount",
    ].sort(),
  );
  assert.equal(card.id, "managed-abc");
  assert.equal(caseCard({ ...card, evidence: [{}, {}] }).evidenceCount, 2);
});

test("public projections are explicit allowlists and preserve the player boundary", () => {
  const catalog = sql
    .split("create function public.published_case_catalog(")[1]
    .split("revoke all")[0];
  assert.doesNotMatch(
    catalog,
    /player_case_document|->'rows'|->'expected'|->'hints'/,
  );
  const briefing = sql
    .split("create function public.managed_case_briefing(")[1]
    .split("revoke all")[0];
  assert.match(briefing, /c\.published_version = v\.id/);
  assert.match(briefing, /p\.user_id = auth\.uid\(\)/);
  assert.doesNotMatch(
    briefing.replaceAll("jsonb_array_length(t->'rows')", ""),
    /->'expected'|->'hints'|'rows'/,
  );
  assert.match(player, /rpc\("published_case_catalog"/);
  assert.match(player, /rpc\("managed_case_version"/);
});

test("admin reads are authorized and documents are fetched on demand", () => {
  for (const name of [
    "loadAdminCaseSummaries",
    "loadAdminCase",
    "loadAdminCaseVersions",
    "loadAdminCaseVersion",
  ]) {
    const body = actions
      .split(`export async function ${name}(`)[1]
      .split("export async function ")[0];
    assert.ok(body.includes("await requireCaseAdmin()"), name);
  }
  const versions = actions
    .split("export async function loadAdminCaseVersions(")[1]
    .split("export async function loadAdminCaseVersion(")[0];
  assert.match(versions, /select\("id,version,created_at"/);
  assert.match(versions, /\.range\(/);
  assert.doesNotMatch(versions, /select\("[^"]*document/);
  const admin = sql.split("create function public.admin_case_catalog(")[1];
  assert.match(admin, /if not public\.is_case_admin\(\)/);
  assert.match(admin, /limit 10 offset/);
});

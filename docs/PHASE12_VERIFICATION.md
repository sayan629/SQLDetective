# Phase 12 verification

Apply migrations in order through `202612240001_phase12.sql`. Provision an administrator as described in DATABASE_SETUP.md. Run `supabase/tests/admin_cases.sql` in SQL Editor and look for the final PASS result. The test rolls back its fixtures.

Run `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/managed-case.test.mjs` for document validation tests. Check /admin with an anonymous visitor, a normal account and an allowlisted administrator. Create a draft, test its dataset, publish it, open it from Case files, solve an objective, then archive and restore it. Verify saved progress and audit records. Check desktop, tablet and mobile widths.

Local checks used a PostgreSQL runtime with simulated Supabase Auth roles. The migration and rollback-only authorization, lifecycle and reward checks passed locally. A browser initialized and queried a structured dataset through the existing DuckDB service. Hosted migration, real administrator access and authenticated browser workflows require separate verification.

## Live gameplay verification

The hosted Observatory Blackout case was played using a temporary confirmed ordinary account in an isolated Chrome session. Both objectives passed, the completed case and positive XP were read back from Supabase, and the temporary account was deleted. The account received a 404 at `/admin`; direct calls to `manage_case` and `admin_dashboard_counts` were denied. This verifies the ordinary-account workflow for this published version.

To repeat, start the app on port 3000 and run `node --env-file=.env --env-file=.env.test.local tests/phase12-live.mjs`. This test requires Chrome and a server-only Supabase service-role key in the ignored test environment file. Set `CHROME_PATH` or `SQL_TEST_URL` if needed. It creates and deletes a temporary account and writes temporary browser data. Never commit the test key.

## Migration and security review

The Phase 12, achievement RLS and publication-fix files are `202612240001_phase12.sql`, `202612240002_achievement_rls.sql` and `202612240003_fix_case_validation.sql`. Their Git blobs were checked against `origin/main` at `f78eec6`. The hosted SQL Editor was used for the migration and a targeted validator/permission patch. The full replacement migration records the corrected validator and permissions; the short patch uses a different SQL statement sequence. Git equality does not establish byte-for-byte equality with SQL previously executed in the hosted editor. Confirming the exact hosted execution history requires access to the project's SQL history or migration records.

The migration grants public read access to `global_leaderboard`, `published_cases` and `managed_case_version`. The version function restricts historical versions to a user's own saved progress. These functions intentionally expose published case documents, including gameplay validation data, to browsers. `is_case_admin` checks the authenticated user's allowlist membership. `manage_case` and `admin_dashboard_counts` check that membership before performing administrative work. The live ordinary-user checks above confirmed denial for both operations. The functions use an empty search path and qualified table references.

Security Advisor warning counts and the current deployed function definitions were not available to the live browser test. Refresh Security Advisor in the Supabase dashboard and review the current findings before treating the hosted warning count as verified. Security-definer warnings can remain for intentionally callable functions; review their grants and bodies individually.

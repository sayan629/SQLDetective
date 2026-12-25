# Phase 12 verification

Apply migrations in order through `202612240001_phase12.sql`. Provision an administrator as described in DATABASE_SETUP.md. Run `supabase/tests/admin_cases.sql` in SQL Editor and look for the final PASS result. The test rolls back its fixtures.

Run `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/managed-case.test.mjs` for document validation tests. Check /admin with an anonymous visitor, a normal account and an allowlisted administrator. Create a draft, test its dataset, publish it, open it from Case files, solve an objective, then archive and restore it. Verify saved progress and audit records. Check desktop, tablet and mobile widths.

Local checks used a PostgreSQL runtime with simulated Supabase Auth roles. The migration and rollback-only authorization, lifecycle and reward checks passed locally. A browser initialized and queried a structured dataset through the existing DuckDB service. Hosted migration, real administrator access and authenticated browser workflows require separate verification.

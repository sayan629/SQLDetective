# Phase 11 verification

Apply the Phase 10 migration followed by `supabase/migrations/202612230001_phase11.sql` in the Supabase SQL Editor. Run `supabase/tests/leaderboard.sql` afterward. It creates temporary fixtures in a transaction and rolls them back. Expect the final PASS result.

Run `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/leaderboard.test.mjs` for local checks. In the browser, check search, next and previous pages, the current detective card, and narrow layouts. Check the existing sign-in and investigation flows after migration.

Live migration, RLS and browser integration require a configured Supabase project and must be verified separately.

## Local verification results

The Phase 10 and Phase 11 migrations and the rollback-only leaderboard SQL test passed in a local PGlite PostgreSQL runtime with a minimal simulated Supabase Auth schema and roles. This checks SQL execution and the tested permissions locally. It does not verify a hosted Supabase project.

The production page was opened at desktop, tablet and mobile widths. The unavailable state rendered without horizontal overflow. The populated leaderboard, authenticated position, search and pagination still require browser verification after applying the hosted migration.

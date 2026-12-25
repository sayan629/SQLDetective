# SQL Detective development instructions

Preserve the existing Next.js, Supabase and DuckDB architecture. Read the installed Next.js documentation before changing Next.js APIs. Keep browser SQL local and reward writes in the trusted database functions.

For leaderboard changes, preserve the public projection, stable global ranks and Phase 10 RLS. Run the leaderboard tests and document live database verification separately.

## Phase 12 administration

Provision administrators through the private allowlist only. Never use user-editable Auth metadata for authorization. Validate structured documents in PostgreSQL before publishing immutable versions. Keep SQL execution in the browser and audit all changes through the management function.

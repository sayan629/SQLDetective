# Player case confidentiality

The database projects published documents using an allowlist. Player responses
contain case metadata, dataset records, objective instructions, dependencies and
hint levels. They omit expected results, validation metadata and hint text.
The admin page checks the session and `is_case_admin` before reading drafts.
The editor loads historical versions through a server action with the same
check. Both reads use the caller's authenticated client and the existing
admin-only table RLS policies. The player RPC remains projected even for an
administrator. Copying a version changes the editor's working draft only.
Published versions remain immutable through the application.

The player reveals a hint through `reveal_objective_hint`. The separate
`revealed_managed_hint` function returns content only when the caller has
already revealed that level for their own case and objective. Managed case
validation continues through `submit_objective_result`. Anonymous visitors can
browse published cases. They must sign in to validate managed cases or reveal
their hints. Managed hint requests are checked against the selected immutable
version and objective before counters change. The user-progress row lock
serializes concurrent reveals.

Built-in case validation and hint text are served by Next.js Server Actions.
Guest hint progression uses signed, session-local receipts. Configure a stable,
random server-only `SQL_DETECTIVE_HINT_SECRET` of at least 32 random bytes
across application instances for reliable guest hint receipts. Without it,
each process generates an ephemeral key and receipts can expire on restart
or when requests reach another instance. Never prefix this variable with
`NEXT_PUBLIC_`.

## Local verification

Run the application checks and
`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/case-confidentiality.test.mjs`.
The SQL regression script `supabase/tests/player_case_projection.sql` requires
a disposable local Supabase database with all migrations applied. It creates
synthetic accounts and versions inside a transaction and rolls back. It is
not a read-only script. Do not run it against production.

On a disposable local Supabase instance, apply the complete migration history
and run the SQL script with `psql -X -v ON_ERROR_STOP=1 -f
supabase/tests/player_case_projection.sql` using the local connection settings.
The separate `node tests/player-hint-concurrency.mjs` test requires `psql` on
PATH and `LOCAL_SUPABASE_TEST_DATABASE_URL` set to the disposable local
PostgreSQL database on port 54322. It creates temporary committed fixtures,
observes a lock wait in a second connection, checks the counters and removes
the fixtures. Do not use a shared database. A forcibly terminated test may
require manual cleanup of its synthetic `test-*` case and test user.

## Manual production rollout after approval

1. Review the entire new migration and test it on a disposable Supabase
   environment. Verify both ordinary and administrator accounts and historical
   version access.
2. Take a database backup and plan a coordinated application and database
   rollout. Older application builds expect full documents and may stop working
   after the projection changes.
3. In the Supabase SQL Editor, open a new query and paste the complete contents
   of `supabase/migrations/202612250001_player_case_projection.sql`. Run it
   only after explicit approval. It runs in a transaction.
4. Deploy the matching application, configure the server-only hint secret,
   then verify publication, hint ordering, completion and admin editing using
   test accounts. Inspect RPC responses for private fields.
5. If a migration was applied manually, reconcile CLI migration history only
   after independently verifying its exact effects. Do not mark it applied
   merely because the SQL Editor reported success.

## Rollback considerations

The migration changes function bodies and grants without rewriting documents.
Take a copy of the previous definitions before rollout. Restoring the old
public functions would re-expose answers and hints. Prefer a forward fix or
temporarily disable affected public RPCs with an approved maintenance plan.
Application and database versions must remain compatible during rollback.

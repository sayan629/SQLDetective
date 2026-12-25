# Supabase setup

Phase 10 uses Supabase Auth and PostgreSQL. Browser SQL execution remains in DuckDB-WASM. The app runs without Supabase configuration in guest mode, but registration, sign-in, saved progress, and live integration tests require your own Supabase project.

1. Create a Supabase project. In Authentication > URL Configuration, set the site URL to `http://localhost:3000` for local development. Add `http://localhost:3000/auth/callback` to redirect URLs. Add deployed origins and their `/auth/callback` paths before deploying.
2. Copy `.env.example` to `.env.local` (or use the existing `.env`). Replace the placeholders with the project URL and anon key from Project Settings > API. Never put a service-role key in a `NEXT_PUBLIC_` variable. Restart `pnpm dev` after editing the file.
3. Apply `supabase/migrations/202612220001_phase10.sql` to an empty project using the Supabase SQL Editor or a migration workflow. The migration creates tables, triggers, policies, private validation rules, and reward functions. It does not create example users.
4. For Google sign-in on hosted Supabase, create a Web application OAuth client in Google Cloud. Add `http://localhost:3000` as an authorized JavaScript origin. Add the **Supabase project's** `/auth/v1/callback` URL (shown on the Google provider page) as an authorized redirect URI in Google Cloud. In Supabase Authentication > Providers > Google, enable the provider and enter the Google Client ID and Client Secret. These Google credentials belong in the Supabase Dashboard, not in this app's `.env`; no `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` environment variable is read by the Next.js app. Separately, keep `http://localhost:3000/auth/callback` in Supabase's allowed redirect URLs so the app can exchange the returned code.
5. Decide whether email confirmation is required in Authentication settings. Confirm the email templates support the configured redirect route. The app also provides `/auth/confirm` for token hash links and `/update-password` for recovery.

## LAN password recovery test

If a recovery email still opens localhost, check Supabase Authentication > URL Configuration and Email Templates > Reset password. Supabase uses the Site URL as a fallback when the requested redirect is not allowed. A template using `{{ .SiteURL }}` or a literal localhost URL can also force links to localhost. The default `{{ .ConfirmationURL }}` link carries the requested redirect. Check the actual email link before changing templates. See [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) and [email template variables](https://supabase.com/docs/guides/auth/auth-email-templates).

For a LAN-only development test, set the Site URL to `http://192.168.1.33:3000` if you want that address as the fallback. Keep the LAN redirect allowlist entry and also add `http://192.168.1.33:3000/auth/callback?next=/update-password` explicitly. Request a fresh email from the Android browser after saving the settings. Inspect the link's `redirect_to` parameter before opening it. It should point to the LAN callback. Never share the full recovery link, which contains a one-time credential.

For development on this Windows network, start Next.js with `pnpm dev --hostname 0.0.0.0 --port 3000` and open `http://192.168.1.33:3000/reset-password` on the device you are testing. `next.config.ts` allows `192.168.1.33` as a development origin. If the LAN IP changes, update that allowlist entry. Keep `NEXT_PUBLIC_SUPABASE_URL` pointed at the Supabase project; it is not the LAN URL.

In Supabase Authentication > URL Configuration, add `http://192.168.1.33:3000/auth/callback` to Redirect URLs alongside the localhost callback. The recovery request uses the current browser origin and asks Supabase to return to `/auth/callback?next=/update-password`. The callback exchanges the recovery code for a session, then redirects to `/update-password`, where the form calls Supabase Auth `updateUser` with the new password. Request the email and open its link in the **same browser on the same device** so the PKCE verifier cookie is available. If you use a custom recovery email template with a token hash, the existing `/auth/confirm` route can verify that link and continue to `/update-password`.

Test with a real email/password account: request a reset, open the email link, set a new password, sign out, and sign in with the new password. Also confirm the old password no longer signs in. This live email flow needs a working SMTP configuration and is not covered by the local build checks.

## Data and security

`profiles.id` references `auth.users.id` and is created by a database trigger. `user_progress`, `case_progress`, `objective_progress`, `user_achievements`, `investigation_sessions`, and `investigation_queries` store per-user state. `achievements` is a read-only catalog. Private objective rules are accessible only through trusted functions. RLS own-row SELECT policies exist for every user-specific public table. Direct client INSERT, DELETE, and reward UPDATE privileges are revoked. Profile names can be updated by their owner. The RPC functions take the authenticated user ID from `auth.uid()`, not from a client parameter.

The client sends structured result cells to `submit_objective_result`. The database checks the result shape and expected data, objective order, and prior completion before awarding XP. The score is capped at 1,000 and written in the same transaction as progress. Query text is never sent to Supabase; `record_query_attempt` receives a SHA-256 fingerprint and coarse success/JOIN flags. Browser-side evidence can be forged by a modified client. Treat these checks as gameplay consistency, not a security boundary for prizes or competitive rankings.

## Remote verification after configuration

Use two test accounts to check registration, confirmation (if enabled), sign-in, Google redirect, password recovery, sign-out, and session restoration after reload. Complete an objective in each playable case and refresh to verify saved objectives, hints, XP, rank, achievements, and case completion. Submit the same completed result twice and verify XP and score do not change. Check that account A cannot read or write account B's rows through the API. Check that direct updates to `user_progress` and `case_progress` fail. Invalid IDs, skipped hints, and malformed result columns should fail or return an incorrect outcome. The local automated tests do not replace these project-backed checks.

For a database-side RLS isolation check without creating lasting accounts, run `supabase/tests/rls_isolation.sql` in the Supabase SQL Editor. It creates two temporary auth users in a transaction, simulates each authenticated role, checks own-row visibility and direct XP write denial, then rolls back. Look for the final `PASS` row. This database-role test supplements, but does not replace, a browser test with two real signed-in accounts.

For direct live integration verification, `tests/live-supabase.mjs` creates two temporary email/password users, checks own-row RLS and reward behavior, signs into the application in a separate headless Chrome session, reloads, signs out, and deletes the test users. It needs a **server-only** `SUPABASE_SERVICE_ROLE_KEY` in an ignored `.env.test.local` file. Never prefix that name with `NEXT_PUBLIC_`, put it in browser code, or commit the file. Run `node tests/live-supabase.mjs` while `pnpm dev` serves `http://localhost:3000`. The script reports whether public registration succeeded or required admin creation because confirmation mail could not be delivered; these are distinct outcomes. Remove `.env.test.local` after verification.

## Phase 11 leaderboard

Apply `202612230001_phase11.sql` after Phase 10. The `global_leaderboard` function returns a limited public projection to anonymous and authenticated callers. It ranks persisted XP descending, completed case count descending, then an independently generated public UUID ascending. No historical tie timestamp is assumed. The caller's position is derived from `auth.uid()`. Private tables retain their existing RLS and write permissions. See `docs/PHASE11_VERIFICATION.md` for rollback-only SQL tests.

## Phase 12 administration

Apply `supabase/migrations/202612240001_phase12.sql` after the Phase 10 and 11 migrations. To provision an administrator, find the intended user's UUID in Supabase Authentication > Users. In the SQL Editor, run the following with that UUID substituted.

```sql
insert into private.case_admins(user_id) values ('USER_UUID_HERE'::uuid);
```

Remove access with a matching DELETE in the SQL Editor. Never grant clients access to the private schema or add a role through user metadata. The account must sign in normally and can then open Admin workspace from My desk.

Admin routes check the authenticated identity against the private allowlist. Database functions repeat the check for every mutation. Ordinary users cannot write cases, versions, audit rows or the allowlist. Published documents are public gameplay content, including expected answers, as with the existing browser validator.

The editor accepts structured tables, columns, rows and references. Supported types are INTEGER, DOUBLE, VARCHAR, BOOLEAN and TIMESTAMP. Identifiers use lowercase letters, digits and underscores and begin with a letter. References specify column, table and target. Objectives have unique IDs, dependencies on earlier objectives, typed expected columns and rows, and exactly three ordered hints. Insert example structure in the editor for a starting document.

Save a draft, validate and test it in browser DuckDB, then confirm publication. Each publication creates an immutable version with its own progress and validation IDs. Editing a draft leaves the active version unchanged until publication. Archive or unpublish prevents new starts; existing saved versions remain available to their owners. Restore returns the case to draft. Built-in source cases remain unchanged and cannot be edited in this interface.

The audit log records management actions and dataset, objective and hint changes. Run `supabase/tests/admin_cases.sql` in the SQL Editor after migration. Its fixtures roll back.

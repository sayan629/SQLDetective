# Phase 10 live verification

Live project checks were run against the configured Supabase project with `tests/live-supabase.mjs`. The script used a server-only service-role key from ignored `.env.test.local` to create and delete temporary users. That key was never sent to browser code. The migration and the SQL Editor transaction-only RLS test were run before this suite.

## Passed

- Two confirmed email/password test accounts authenticated successfully through Supabase Auth.
- Both accounts signed into the app in a headless Chrome browser; the protected `/account` route loaded for each.
- Browser sign-out returned to the home page, and `/account` redirected to sign-in afterward.
- Each authenticated account saw only its own profile, user progress, cases, and objectives through PostgREST. Account A could not see account B's records, and vice versa.
- A direct client attempt to update XP was denied.
- Hint, objective, and XP data survived a fresh API login and a full browser reload.
- Duplicate objective and case-final submissions returned `already-completed` and did not add XP twice.
- Completing all mandatory objectives closed the case, kept its score within 1,000, and persisted the completion record.
- The harness deleted both temporary test users successfully after each run.
- The earlier SQL Editor RLS isolation check reported `PASS`; the real-account checks above supplemented it.
- Google sign-in and saved hint restoration were confirmed in the user's browser. A separate automated browser also reached Google's sign-in page from the app.

## Not verified

- Successful **public email/password registration** with a confirmation email. Public `signUp` attempts returned Supabase `over_email_send_rate_limit`; the harness used admin-created, confirmed users for the remaining tests. The registration form's successful confirmation-email path needs a later retry after the project's email limit resets, with a reachable inbox. This does not affect the confirmed email/password login checks.
- Password recovery and reset were not exercised with a real inbox during this run.

The automated browser tests use `http://localhost:3000`. Run `pnpm test:live-supabase` while the dev server is running and with `.env.test.local` populated. Set `SQL_TEST_SKIP_SIGNUP=1` to skip public sign-up attempts while the Supabase email limit is exhausted. Remove the ignored test key file after verification.

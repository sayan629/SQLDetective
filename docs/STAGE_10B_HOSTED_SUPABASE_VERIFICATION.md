# Stage 10B — Hosted Supabase read-only security verification

## Executive summary

**Verdict — NOT READY for production approval.** The required hosted evidence is unavailable. This is an access limitation, not a finding that production is misconfigured.

The local 12-migration inventory matches the Stage 8C package manifest. Hosted migration history, actual definitions, privileges, policies and settings remain NOT VERIFIED. No hosted connection was attempted because the intended project identity and a role without write privileges could not be established safely.

## Connection identity and read-only boundary

No Supabase database connector was available. No psql or Supabase CLI was found on PATH, and no read-only connection environment configuration was visible by name. A local linked-project marker from earlier work is insufficient to establish a read-only database session. No service-role or database-owner credentials were used. No credentials were read, printed or saved.

A future audit needs an authorized metadata channel with independently confirmed project identity and a role with no write or privileged function-execution rights. Confirm those properties before querying. Do not substitute an owner or service-role connection. No SQL was executed in this stage.

## Migration inventory

Local files were compared with the verified release manifest. All 12 match. The manifest SHA-256 is da5537482060ceb10bbf61e12ba66b853b3292c3fb9c049bb7422a945d850fe8.

| Version | Local file | Hosted history |
| --- | --- | --- |
| 202612220001 | phase10 | NOT VERIFIED |
| 202612230001 | phase11 | NOT VERIFIED |
| 202612240001 | phase12 | NOT VERIFIED |
| 202612240002 | achievement_rls | NOT VERIFIED |
| 202612240003 | fix_case_validation | NOT VERIFIED |
| 202612250001 | player_case_projection | NOT VERIFIED |
| 202612250002 | reward_challenge_schema | NOT VERIFIED |
| 202612250003 | issue_objective_challenge | NOT VERIFIED |
| 202612250004 | authoritative_reward_submission | NOT VERIFIED |
| 202612250005 | case_loading_projections | NOT VERIFIED |
| 202612250006 | cleanup_candidate_selection | NOT VERIFIED |
| 202612250007 | query_telemetry_rate_limit | NOT VERIFIED |

Hosted recorded count, duplicates, missing and unexpected versions are unknown. No migration metadata query was run. Do not infer application from local file presence or repair history on this evidence.

## RLS and table privileges

The following is the intended final SQL design. Every hosted row remains NOT VERIFIED, including table existence, ownership, effective privileges, RLS enabled/forced state, policy expressions and default ACLs. The migrations enable RLS where indicated; they do not generally force RLS. Actual force flags require catalog inspection.

| Table | Expected RLS and policy | Intended ordinary access | Hosted |
| --- | --- | --- | --- |
| public.profiles | Enabled; profiles_read_own and profiles_update_name_own, auth.uid() = id for USING and update WITH CHECK | Authenticated SELECT and UPDATE(display_name) only | NOT VERIFIED |
| public.user_progress | Enabled; user_progress_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.case_progress | Enabled; case_progress_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.objective_progress | Enabled; objective_progress_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.user_achievements | Enabled; user_achievements_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.investigation_sessions | Enabled; investigation_sessions_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.investigation_queries | Enabled; investigation_queries_read_own, auth.uid() = user_id | Own SELECT only | NOT VERIFIED |
| public.achievements | Enabled; achievements_read_catalog, true for authenticated SELECT | Authenticated SELECT only | NOT VERIFIED |
| public.managed_cases | Enabled; admin_cases_read, is_case_admin() | Admin-only rows through authenticated SELECT | NOT VERIFIED |
| public.managed_case_versions | Enabled; admin_versions_read, is_case_admin() | Admin-only full documents through authenticated SELECT | NOT VERIFIED |
| public.case_admin_audit | Enabled; admin_audit_read, is_case_admin() | Admin-only rows through authenticated SELECT | NOT VERIFIED |
| private.case_admins, private.objective_rules | Private schema usage revoked from ordinary roles; no explicit RLS requirement in initial definitions | No ordinary direct access | NOT VERIFIED |
| private.reward_case_versions, private.reward_objectives, private.objective_challenges, private.reward_events | RLS enabled, direct privileges revoked | No ordinary direct access | NOT VERIFIED |
| private.objective_ordering_reviews, private.objective_submission_receipts | RLS enabled, direct privileges revoked | No ordinary direct access | NOT VERIFIED |
| private.query_telemetry_limits | RLS enabled, privileges revoked from PUBLIC, anon, authenticated and service_role | No ordinary direct access | NOT VERIFIED |

For the own-row SELECT policies, the role is authenticated and USING compares the current auth.uid() to user_id. SELECT policies have no WITH CHECK expression. Admin SELECT policies use is_case_admin(); the achievement SELECT policy uses true. Inspect any additional policies because permissive policies can widen access. Check schema USAGE, sequence privileges, table and column ACLs, default ACLs and role inheritance. PUBLIC and anon should have no direct user or private data access. service_role has privileged platform capabilities and must be assessed separately, never used for this audit.

## Function and RPC permissions

Expected final source behavior is listed below. All hosted owners, SECURITY DEFINER flags, proconfig/search_path and effective EXECUTE permissions are NOT VERIFIED. A grant to authenticated does not itself grant admin authority. A dash in the intended caller column means no ordinary API caller. PUBLIC means the PostgreSQL pseudo-role, not the public schema.

| Signature | Intended callers | Definer and authorization |
| --- | --- | --- |
| public.handle_new_user() | Trigger only | Definer, empty search_path; auth user creation trigger |
| public.is_case_admin() | authenticated | Definer, empty path; auth.uid() and private allowlist |
| public.manage_case(text,uuid,text,jsonb) | authenticated | Definer, empty path; admin check and publication validation |
| public.admin_dashboard_counts() | authenticated | Definer, empty path; admin check |
| public.admin_case_catalog(text,text,text,text,integer) | authenticated | Definer, empty path; admin check |
| public.published_case_catalog(text) | anon, authenticated | Definer, empty path; published catalog projection |
| public.managed_case_briefing(uuid) | anon, authenticated | Definer, empty path; public or authorized pinned briefing |
| public.published_cases(), public.managed_case_version(uuid) | anon, authenticated | Definer, empty path; projected data, version access checks |
| public.revealed_managed_hint(text,text,text) | authenticated | Definer, empty path; own revealed level |
| public.reveal_objective_hint(text,text,text) | authenticated | Definer, empty path; own progress, sequential hint checks |
| public.issue_objective_challenge(text,text,text) | authenticated | Definer, empty path; auth.uid(), version, prerequisites and completion checks |
| public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid) | authenticated | Definer, empty path; bound challenge, receipt, trusted rules and reward transaction |
| public.submit_objective_result(text,text,jsonb,jsonb,boolean) | None | Legacy definer disabled and ordinary EXECUTE revoked |
| public.record_query_attempt(text,text,boolean,boolean) | authenticated | Definer, empty path; bounded telemetry in 007 |
| public.delete_account_data(uuid) | service_role only | Definer, empty path; caller must be trusted server |
| public.set_objective_join_designation(text,text,text,boolean) | authenticated | Definer, empty path; internal admin check |
| public.global_leaderboard(text,integer,integer) | anon, authenticated | Definer, empty path; public ranking projection |
| private.cleanup_objective_submissions(integer) | Trusted maintenance only | Definer, empty path; bounded cleanup |
| private.consume_objective_challenge(uuid,text,text,text) | Internal only | Definer, empty path; authenticated ownership and expiry |
| private.refresh_verified_achievements(uuid,text) | Internal only | Definer, empty path; server-derived eligibility |
| private.refresh_achievements(uuid,text) | None | Legacy writer disabled |
| private.ensure_case_session(uuid,text), private.ensure_case_session_base(uuid,text) | Internal only | Definer helpers, private schema |
| private.register_reward_objective(text,text), private.on_reward_objective_insert() | Internal/trigger only | Definer, empty path; registration |
| private.guard_objective_ordering(), private.guard_reward_ordering() | Trigger only | Definer, empty path; immutable ordering checks |
| private.reward_rule_available(text,text,text) | Internal only | Definer, empty path; ordering and registration consistency |
| private.validate_case_document(jsonb), private.player_case_document(jsonb) | Internal only | Empty path, invoker helpers |
| private.managed_rule_ordering(text,text,jsonb,jsonb), private.builtin_rule_verified(text,text,jsonb,jsonb,text[],boolean) | Internal only | Empty path, invoker helpers |
| private.check_result(jsonb,jsonb,jsonb,jsonb,boolean), private.check_verified_result(jsonb,jsonb,jsonb,jsonb,boolean,boolean), private.rank_for_level(integer) | Internal only | Empty path, invoker helpers |

Migration 004 explicitly transfers key privileged functions to postgres at lines 838–851. Migration 007 transfers the telemetry RPC to postgres at line 90. Earlier and later definitions may depend on the migration executor for ownership. Explicit revocations and grants are the intended ACL baseline. Verify PUBLIC, anon, authenticated and service_role effective EXECUTE separately, including inherited and default privileges. The hosted owners, ACLs, definitions and signatures have not been observed. No function was invoked.

## Constraints, triggers and indexes

The source defines the auth user creation trigger, objective registration trigger and ordering guards. Reward events have a uniqueness constraint per user, case, version, objective and reward type, including null handling for completion events. Receipts are unique per user/request and reference the challenge and owner together. Challenge and receipt foreign keys, expiry checks and limiter credit bounds should be compared in full. Review the active-session unique index, progress indexes, leaderboard XP index, challenge lookup index, receipt time indexes and verified-event partial index. Check actual validity and definitions, including index predicates. All hosted metadata remains NOT VERIFIED.

## Reward and challenge integrity

**PASS for static design only.** Migration 004 lines 359–434 and 561–759 bind issuance and submission to auth.uid(), the current published version and objective prerequisites. Challenges expire after ten minutes and correct submissions consume them under lock. Progress-first locking serializes the receipt and reward transaction. Receipt digests and request IDs protect retries; unique events and progress checks prevent duplicate rewards. XP and case completion are computed in the database. Lines 493–518 derive SQL Explorer from ten distinct verified objective events and JOIN Specialist from three verified JOIN-designated events. Legacy submission is disabled at lines 543–557.

Hosted definitions, constraints and actual concurrency behavior are NOT VERIFIED. A browser can fabricate matching structured results, so genuine SQL execution cannot be proven. This limitation is accepted only for casual educational use. No rewards were submitted.

## Player and administrator isolation

**PASS for static design only.** Migration 001 projects player data without expected rows or unrevealed hint text. A previously pinned version may remain accessible to its player. Migration 005 returns explicit catalog and briefing fields; admin catalog checks is_case_admin(). Admin management also checks the private allowlist. Hint retrieval checks the caller's own progress. Hosted policy enforcement, effective access to admin RPCs, and two-account isolation are NOT VERIFIED. No accounts were used or created.

## Account deletion and Storage

Migration 004 lines 794–830 restricts delete_account_data to service_role, locks user progress then the Auth user, and takes SHARE locks on Storage objects and buckets before checking ownership. It refuses deletion when owned Storage dependencies remain. Lock timeout is three seconds. The application action at src/app/actions/objective-challenge.ts lines 37–87 checks explicit confirmation and derives the target from getUser(). The service-role credential stays server-side.

The SHARE locks can temporarily block unrelated Storage writes. Hosted Storage policies, table privileges, ownership fields and installed function behavior are NOT VERIFIED. No account or Storage operation was invoked.

## Migration 007

**PASS for static design only.** Migration 007 creates private.query_telemetry_limits with a cascading user_progress foreign key, RLS and direct privilege revocations. The definer RPC uses auth.uid(), a per-user FOR UPDATE NOWAIT lock, server clock time and PT429 on contention or exhaustion. Short capacity is 30 tokens with one token per second refill; sustained capacity is 300 with one token per 12 seconds refill. Backward clock movement grants no credit and cannot move the stored timestamp backward. Rejected calls do not write telemetry. The RPC has an empty search_path and explicit EXECUTE revocations followed by an authenticated grant.

The local file matches the release manifest. The hosted table, function definition, grants and actual limiter behavior are NOT VERIFIED. No telemetry requests were sent.

## Performance and cleanup

Migration 006 selects expired candidates, locks progress first with SKIP LOCKED, and rechecks expiry and 24-hour receipt retention. The cleanup function is private. A trusted scheduled invocation and backlog monitoring are needed for ongoing cleanup. No hosted scheduled-job metadata was accessible. Schedule existence, index validity, constraint validity and hosted performance are NOT VERIFIED. No cleanup or EXPLAIN ANALYZE was run.

## Risk register

| Class | Evidence and impact | Launch effect | Recommended action |
| --- | --- | --- | --- |
| CRITICAL | No hosted critical exposure established; hosted state unknown | Unknown | Verify actual grants and policies before approval |
| HIGH | Hosted identity, migration history and effective ACLs unavailable; unauthorized access cannot be ruled out | Blocks approval | Obtain authorized read-only metadata access and compare final definitions |
| HIGH | Browser evidence is forgeable by design | Accepted for casual use only | Require separate trusted verification before competitive use |
| MEDIUM | Storage SHARE locks and unverified cleanup schedule can affect availability | Monitor before sustained usage | Verify schedule and operational alerts; assess contention |
| MEDIUM | Hosted Auth and environment settings unknown | Blocks live launch verification | Confirm settings and stable server-only secret through authorized operators |
| LOW | Local source cannot establish actual hosted RLS force flags, default ACLs or index validity | Blocks a complete audit | Inspect catalogs through the approved read-only channel |

Any remediation, test-account exercise, permission change, migration, scheduler setup or configuration change requires separate approval. Missing evidence is not proof of a missing or incorrect hosted object.

## Manual verification still needed

1. Establish the intended hosted project identity using an authorized read-only metadata channel. Demonstrate the role has no write privileges before any database inspection.
2. Compare migration history, final function definitions, owners, ACLs, search paths, RLS policies, constraints and indexes against the local source. Inspect effective privileges and default ACLs.
3. Review Storage policies and scheduled cleanup metadata without invoking application functions.
4. Confirm HTTPS Site URL, exact callback and recovery allowlists, Google provider callback and consent, email delivery and confirmation settings, and Auth abuse protection in the hosted dashboard.
5. Confirm public variables and server-only variables in the correct deployment scope without exposing values. Verify a stable random hint secret of at least 32 bytes across instances. No deployment settings were accessed.
6. Two-account isolation, authentication delivery, reward replay and deletion behavior require separately approved tests. They cannot be proven by this static review.

## Final safety confirmation

Hosted connection established — No. Role used — None. Read-only database privileges verified — No, access was unavailable. SQL statements executed — None. SQL writes — None. Migrations executed — None. Side-effecting functions invoked — None. Production records modified — None. Accounts created or deleted — None. Configuration changes — None. Commits, pushes and deployments — None.

Only this new report was created. No Stage 10C work was started.

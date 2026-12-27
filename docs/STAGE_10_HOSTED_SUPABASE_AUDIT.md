# SQL Detective — Stage 10 hosted Supabase audit

## Executive summary

**Verdict: CONDITIONALLY READY for a casual educational launch, pending hosted verification.** Do not authorize production migration or release from this report alone.

Hosted access was unavailable through the available tooling. No hosted metadata, Auth settings, or deployment settings were queried. The conclusions below are static expectations, not observations of the hosted database. No hosted security check is marked PASS.

A local source discrepancy needs resolution before release. The original project contains 11 migration files, while the isolated Stage 8B release candidate contains 12. Migration 007 and its three associated tests are absent from the original project. The release candidate also contains the release environment document missing from the original. Use the approved release package as a distinct artifact and reconcile it with the intended deployment source before any migration operation.

## Scope and evidence

- Inspected D:/SQL Detective and compared its migration hashes with the previously audited Stage 8D checkout.
- All 11 original migration files match the checkout byte for byte.
- The release candidate has an additional 202612250007_query_telemetry_rate_limit.sql. Its SQL was reviewed in the checkout in Stage 9.
- The linked-project marker exists locally. A marker alone does not provide a safe authenticated metadata channel. No Supabase or PostgreSQL CLI was found on PATH, no project-local Supabase executable was found, and no CLI access-token file was present at the standard location. No Supabase database connector was available.
- No environment file contents, passwords, tokens, or keys were inspected or printed. Local environment filenames do not establish hosted configuration.
- No SQL was executed, including read-only SQL. No remote commands, migrations, repairs, deployments, commits, pushes or account operations were performed.

Status terms below distinguish **PASS (static)** from **NOT VERIFIED (hosted)**. A missing local release file is a confirmed discrepancy. No hosted failure has been established.

## Migration inventory

Paths are relative to supabase/migrations. Versions are ordered by filename.

| Version and file | Original | Release candidate | Hosted history |
| --- | --- | --- | --- |
| 202612220001_phase10.sql | Present | Present | NOT VERIFIED |
| 202612230001_phase11.sql | Present | Present | NOT VERIFIED |
| 202612240001_phase12.sql | Present | Present | NOT VERIFIED |
| 202612240002_achievement_rls.sql | Present | Present | NOT VERIFIED |
| 202612240003_fix_case_validation.sql | Present | Present | NOT VERIFIED |
| 202612250001_player_case_projection.sql | Present | Present | NOT VERIFIED |
| 202612250002_reward_challenge_schema.sql | Present | Present | NOT VERIFIED |
| 202612250003_issue_objective_challenge.sql | Present | Present | NOT VERIFIED |
| 202612250004_authoritative_reward_submission.sql | Present | Present | NOT VERIFIED |
| 202612250005_case_loading_projections.sql | Present | Present | NOT VERIFIED |
| 202612250006_cleanup_candidate_selection.sql | Present | Present | NOT VERIFIED |
| 202612250007_query_telemetry_rate_limit.sql | **Absent** | Present | NOT VERIFIED |

Expected release count 12, original source count 11. Hosted recorded count, missing or unexpected versions, duplicates and actual installed definitions are unknown. The previous local verification of the candidate cannot establish hosted migration history. Manual SQL Editor application may also differ from CLI history. Reconcile definitions and history independently before any separately approved repair.

## Expected authorization and RLS

| Objects | Intended boundary | Hosted |
| --- | --- | --- |
| public.profiles | Own-row read; authenticated update limited to display_name | NOT VERIFIED |
| public.user_progress, case_progress, objective_progress | Own-row read; reward writes through controlled functions | NOT VERIFIED |
| public.user_achievements, investigation_sessions, investigation_queries | Own-row read; no direct player writes | NOT VERIFIED |
| public.achievements | Authenticated catalog read, RLS enabled, no player writes | NOT VERIFIED |
| public.managed_cases, managed_case_versions, case_admin_audit | RLS, admin-only direct reads; mutations through checked management RPC | NOT VERIFIED |
| private.case_admins, objective_rules | Private schema inaccessible to ordinary API roles; no direct player access | NOT VERIFIED |
| private.reward_case_versions, reward_objectives, objective_challenges, reward_events | RLS and direct access revoked | NOT VERIFIED |
| private.objective_submission_receipts, objective_ordering_reviews | RLS and direct access revoked | NOT VERIFIED |
| private.query_telemetry_limits | RLS and direct access revoked in candidate 007 | NOT VERIFIED |

Sources include 202612220001 lines 2–3 and 137–156, 202612240001 lines 1–41, 202612240002 lines 3–7, 202612250002 lines 176–181, and 202612250004 lines 7–17 and 30–49. Candidate 007 lines 5–14 adds the telemetry table.

Check schema USAGE, table and sequence ACLs, default privileges and inherited role memberships as well as RLS. Verify actual policies and column-level grants. RLS alone does not replace restricted function privileges.

## Function and RPC expectations

All functions below require actual owner, ACL, search_path and SECURITY DEFINER inspection on the hosted database. The intended grants describe final migration behavior, not confirmed hosted ACLs. Empty search_path is specified for privileged functions in the cited definitions. Some earlier functions rely on the migration executor for ownership and default privileges; verify those explicitly.

| Function | Intended access and checks | Hosted |
| --- | --- | --- |
| public.is_case_admin() | Authenticated execution; checks auth.uid() against private.case_admins | NOT VERIFIED |
| public.manage_case(text,uuid,text,jsonb) | Authenticated execution, internal admin check and document validation | NOT VERIFIED |
| public.admin_case_catalog(text,text,text,text,integer), admin_dashboard_counts() | Authenticated execution, internal admin authorization | NOT VERIFIED |
| public.published_case_catalog(text), managed_case_briefing(uuid) | Anonymous/authenticated projected fields only; published or explicitly permitted pinned briefing | NOT VERIFIED |
| public.published_cases(), managed_case_version(uuid) | Anonymous/authenticated player projection; exclude answer rules and unrevealed hint text | NOT VERIFIED |
| public.reveal_objective_hint(text,text,text), revealed_managed_hint(text,text,text) | Authenticated, own progress, sequential reveal and checked hint identity | NOT VERIFIED |
| public.issue_objective_challenge(text,text,text) | Authenticated identity, current published version, prerequisites and completion checks; ten-minute expiry | NOT VERIFIED |
| public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid) | Authenticated identity, bound challenge, trusted rules, receipt and atomic reward calculation | NOT VERIFIED |
| public.submit_objective_result(text,text,jsonb,jsonb,boolean) | Legacy function disabled and ordinary execution revoked | NOT VERIFIED |
| public.record_query_attempt(text,text,boolean,boolean) | Authenticated only; candidate 007 adds token buckets and NOWAIT locking; telemetry cannot award rewards | NOT VERIFIED |
| public.delete_account_data(uuid) | Service-role execution only; server action must verify the caller and derive the target ID | NOT VERIFIED |
| public.global_leaderboard(text,integer,integer) | Anonymous/authenticated, public projection of ranking fields | NOT VERIFIED |
| public.set_objective_join_designation(text,text,text,boolean) | Authenticated execution with internal admin check | NOT VERIFIED |
| private.consume_objective_challenge(uuid,text,text,text), refresh_verified_achievements(uuid,text), cleanup_objective_submissions(integer) | Private helpers, no ordinary direct execution; cleanup remains a trusted maintenance operation | NOT VERIFIED |

Key sources in supabase/migrations

- 202612250001 lines 5–65 and 68–170 define player projections and hint checks.
- 202612250002 lines 33–66, 90–109 and 154–174 define registration, designation and consumption.
- 202612250004 lines 120–213 protect ordering metadata; 216–358 validate and publish managed documents; 359–434 issue challenges; 436–521 compare results and award achievements.
- 202612250004 lines 523–557 disable legacy reward writers and isolate telemetry from rewards; 561–759 implement verified submission; 794–851 implement deletion, grants and ownership.
- 202612250005 lines 4–85 define catalog, briefing and admin projections.
- 202612250006 lines 5–36 replace cleanup candidate selection.
- Candidate-only 202612250007 lines 5–93 implement telemetry limits. In the original 004 implementation at lines 523–540, this limiter is absent.

For hosted comparison, inspect function signatures and complete definitions, owner, prosecdef, proconfig, ACLs and effective EXECUTE privileges for anon, authenticated and service_role. Verify PUBLIC privileges separately. Check table owners, RLS flags, policies, constraints, indexes and default ACLs. Compare final definitions after all migrations, not superseded definitions in earlier files.

## Reward integrity

**PASS (static design); NOT VERIFIED (hosted).** Migration 004 locks the user's progress row before validating receipts and challenges, checks ownership, expiry and publication state, consumes a correct challenge in the reward transaction, and records a unique reward event. The server computes XP and case completion. Receipts bind a request ID to a server-generated payload digest; conflicting payloads are rejected. SQL Explorer requires ten distinct verified objective events and JOIN Specialist three verified JOIN-designated objective events. Historical events remain legacy. Unique achievements and reward constraints prevent repeated awards in the intended transaction.

Browser-side DuckDB results are client-controlled. The server can compare structured evidence to trusted expected results but cannot prove that SQL was executed. This is acceptable only for the stated casual educational model. Competitive or prize-bearing scoring requires an independent trusted execution or verification design.

Do not submit a real reward during this audit. Verify installed definitions, constraints and grants from catalog metadata. Runtime concurrency and replay behavior on the hosted instance remain NOT VERIFIED.

## Player and admin isolation

**PASS (static design); NOT VERIFIED (hosted).** The admin layout and actions check the authenticated identity and is_case_admin. Database management functions also check admin membership. Player projections omit expected results and unrevealed hints; intentionally published datasets are visible to players. The managed version projection also permits an already pinned version for a player with existing progress. Verify this intended exception against archived and superseded versions.

No test accounts were created. Two-account isolation, ordinary-user admin denial and actual hosted RLS enforcement require a separately approved test with authorized test accounts. They remain NOT VERIFIED.

## Account deletion and Storage

**PASS (static design); NOT VERIFIED (hosted).** src/app/actions/objective-challenge.ts lines 37–87 requires explicit confirmation, verifies the session with getUser, derives the target from that session and uses the server-only service-role client. Migration 004 lines 794–830 restricts the deletion RPC to service_role, locks progress then the Auth user, obtains SHARE locks on Storage objects and buckets, checks ownership and refuses deletion when dependencies exist. The function has a three-second lock timeout. Successful deletion cascades dependent data. Local sign-out follows the committed deletion.

Broad Storage locks can temporarily block unrelated writes. Verify installed ownership fields, Storage policies, foreign keys, grants and lock behavior separately. No deletion or Storage operation was performed.

## Supabase Auth checklist

All hosted settings and live flows are NOT VERIFIED. A dashboard owner should confirm the production HTTPS Site URL, exact callback and recovery allowlists, email confirmation settings, email delivery and reset links, Google provider configuration and its Supabase callback, consent-screen status, and authentication rate limits and abuse protection. Remove unnecessary localhost redirects only under a separate approved change. The local supabase/config.jsonc is development configuration and does not establish hosted settings.

Registration, email delivery, OAuth, login, logout and recovery require separately authorized end-to-end verification. No actual users or credentials were used.

## Production environment

| Variable | Scope | Status |
| --- | --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Public, build-time | NOT VERIFIED |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | Public, build-time | NOT VERIFIED |
| SUPABASE_SERVICE_ROLE_KEY | Server only | NOT VERIFIED |
| SQL_DETECTIVE_HINT_SECRET | Server only, stable across instances, at least 32 random bytes | NOT VERIFIED |

The server action reads the service-role variable on the server. The hint action falls back to process-local randomness if the secret is absent, which can invalidate guest hint receipts across instances. The release candidate documents all four variables in docs/RELEASE_ENVIRONMENT.md; that file is absent in the original project. Verify production and preview scopes separately, HTTPS, canonical hosts, non-public caching of authenticated responses, security headers and redacted operational logging. Do not disclose secret values.

## Risk register

| Severity | Evidence and impact | Casual launch blocker | Recommendation and approval |
| --- | --- | --- | --- |
| CRITICAL | No hosted critical exposure established; hosted state unavailable | Unknown | Inspect actual ACLs and RLS before approval; any remediation needs separate approval |
| HIGH | Original lacks migration 007; original 004 telemetry writes have no token bucket. Unlimited authenticated writes could occur if only that version is deployed | Yes for deployment from original | Confirm release artifact and installed definition; separately approve reconciliation |
| HIGH | Hosted grants and RLS unverified; unexpected grants could expose private data or reward writes | Yes | Inspect catalog metadata and compare final definitions; separately approve any correction |
| HIGH | Browser evidence can be fabricated; competitive rankings are not independently trustworthy | No for casual only | Explicitly accept trust model; separately approve stronger architecture for competitive use |
| MEDIUM | Server-only hint fallback is process-local; cross-instance guest hints may fail | Yes for reliable multi-instance use | Verify a stable shared secret without revealing it; setting changes require approval |
| MEDIUM | Storage SHARE locks can block unrelated writes | No at low volume | Monitor contention and timeouts; redesign only with approval |
| MEDIUM | Cleanup requires trusted scheduling; backlog may grow | Before sustained usage | Verify scheduler and backlog monitoring; scheduling requires approval |
| MEDIUM | Challenge issuance has no explicit request limiter | Conditional | Verify gateway protections and monitor load; changes require approval |
| LOW | Local environment documentation differs from candidate; release operators may miss variables | No if candidate used | Reconcile documentation in a separately approved change |

## Manual hosted verification required

1. Use an authorized read-only metadata channel. Confirm migration history and compare the installed definitions, owners, ACLs, RLS, policies, constraints, indexes and default privileges against the final release SQL.
2. Confirm whether 007 is installed and whether the original or release candidate is the intended deployment artifact. Do not infer installed state from migration filenames.
3. Inspect Auth and Vercel configuration without copying secret values. Confirm the stable hint secret length and generation policy through an authorized operator.
4. Obtain separate approval for any two-account, auth delivery, reward replay or Storage integration tests. These operations were outside this read-only audit.
5. Resolve any privilege mismatch before release. Do not run repair, push, migrations, or configuration changes as part of this audit.

## Completion and isolation

Hosted access available: **No**. Checks executed: local file inventory, SHA-256 comparisons, static migration and application review, tool availability checks. Manual hosted checks: none performed. All hosted migration, authorization, Auth and deployment checks remain NOT VERIFIED.

Only this new report was created. No SQL was executed, no migrations were run, no accounts or data changed, no hosted settings changed, and no deployment occurred. Stop for review before any further stage.

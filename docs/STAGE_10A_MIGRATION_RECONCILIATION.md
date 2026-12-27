# Stage 10A — Migration 007 reconciliation

## Result

PASS. Recovered the exact migration from the verified Stage 8C package. All 12 expected migrations are present in the original project in chronological order.

## Integrity

Source package — D:/SQL-Detective-stage8B-pre-g39xc6/release-package-stage8b

Manifest — release-manifest.stage8b.json inside the package

Manifest SHA-256 — da5537482060ceb10bbf61e12ba66b853b3292c3fb9c049bb7422a945d850fe8

The manifest matched the previously verified Stage 8C hash. All 187 unique entries existed and matched their SHA-256 hashes. All 11 original migrations matched the package. Migration 007 was absent from the original project before recovery.

Source SHA-256 — da36a636ba0d1aa8bf7dd3f29aded4a81a06cab85f201ec3660c509e30461249

Destination SHA-256 — da36a636ba0d1aa8bf7dd3f29aded4a81a06cab85f201ec3660c509e30461249

Size — 4149 bytes. The destination was created exclusively without overwriting a file. The hashes match.

## Migration review

The entire 007 file was inspected. It creates private per-user limiter state with RLS and revoked direct privileges. The RPC derives identity from auth.uid(), locks the user's progress row with FOR UPDATE NOWAIT, and applies short and sustained token buckets using server time. Backward clock movement grants no credit and does not move the saved timestamp backward. The function is SECURITY DEFINER with an empty search_path, owned by postgres, and execution is granted to authenticated after explicit revocations.

The limiter state references user_progress with ON DELETE CASCADE. Account deletion of the associated progress therefore removes the limiter row. The function does not award XP or achievements. The SQL was copied unchanged and was not executed.

## Migration inventory

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| 202612220001_phase10.sql | 24072 | 042a9de6cdf9788aa09a700efab6996ede682f5ea8220ab73be0aeb4a80a6014 |
| 202612230001_phase11.sql | 2549 | a7d1b6592055cf94dc885329abad3ded1a8805c0be09071dc8d1687f10fb69bf |
| 202612240001_phase12.sql | 16623 | 6be64f572c9aa57d81114e3d5512f4836a7df858da206f830a86d67e7a0bfba3 |
| 202612240002_achievement_rls.sql | 413 | 43d7c2e9ff1136abf0068464aff35173f60ed4beb1f2c4db2cacc0220d0ef291 |
| 202612240003_fix_case_validation.sql | 7678 | ad3a2342b05727f5cb9bfe028ed865bc361824cdaa04bd4ae05944b3f046abc6 |
| 202612250001_player_case_projection.sql | 9284 | 1573afdf35f63d30d206132d65537f0843d29bb5a4bc7cf3e0e8999b615027e8 |
| 202612250002_reward_challenge_schema.sql | 8709 | d959b56363dfc627dc4c59a1cb05d63c8231c98587f03eec375eb2d1ff0f51e4 |
| 202612250003_issue_objective_challenge.sql | 4152 | 41d9c322224f5fc0639527b8b9ee18af6ed68df8d00b4cb772fcd6d561704f6e |
| 202612250004_authoritative_reward_submission.sql | 55180 | bfd912f2b7b6992ad542eea089963db3827e638d5c0ed0e263ac624619f0d7f0 |
| 202612250005_case_loading_projections.sql | 4847 | 48fa31a132f751c80f0ff9a72ac21caab811445372f8617280516d0d779be137 |
| 202612250006_cleanup_candidate_selection.sql | 2043 | 39ba10074d66ca86a2d18fa23b9196b7b5d3fd38721bfb4b9d9c7cdeca4755ae |
| 202612250007_query_telemetry_rate_limit.sql | 4149 | da36a636ba0d1aa8bf7dd3f29aded4a81a06cab85f201ec3660c509e30461249 |

Final inventory contains 12 nonempty SQL files, with unique versions and the expected names in order.

## Git and isolation

| State | Before | After migration copy |
| --- | --- | --- |
| HEAD | 136be63dfddf559f54a462851089cddcbc8f694c | 136be63dfddf559f54a462851089cddcbc8f694c |
| Branch | main | main |
| Staged modified | 1 | 1 |
| Unstaged modified | 40 | 40 |
| Untracked | 47 | 48 |
| Deleted | 0 | 0 |

The full Git status after copying differed only by the new migration. The existing staged change was preserved. This report is one additional new untracked file. No existing files were overwritten or modified.

No SQL was executed. No Supabase connection, migration, history repair, production change, staging, commit, push or deployment occurred. Stage 10B has not started.

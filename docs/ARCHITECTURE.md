# Architecture

## Application shell

Next.js App Router renders routes and layout as server components by default. Small client components provide Motion transitions, account form interactions, and the error recovery action. Shared CSS tokens define the palette, typography, borders, and interaction styles. The navigation configuration supplies header links.

## Phase 10 authentication

The sign-in, sign-up, and password recovery routes share a client form connected to Supabase Auth. Google OAuth uses the same PKCE callback route. A separate form updates the password after recovery. `src/proxy.ts` refreshes auth cookies; the protected `/account` server page verifies claims before querying profile and history. When environment variables are absent, forms display a configuration notice. See `docs/DATABASE_SETUP.md`.

## Browser SQL boundary

`src/types/sql-engine.ts` defines the browser DuckDB-WASM engine contract. CodeMirror 6 is the editor. Investigation datasets and progress are separate; player SQL stays in the browser.

## Phase 3 dashboard preview

The dashboard route composes small server-rendered sections and a client-only daily prompt reveal. `src/data/dashboard.ts` owns the typed fictional sample data. Case previews and progress indicators are illustrative. No dashboard data is persisted and no case-solving or SQL execution occurs. The dashboard sidebar uses section anchors and collapses to a horizontally scrollable navigation row on smaller screens.

## Phase 4 case catalog

`src/data/cases.ts` owns typed fictional case definitions. Dashboard summaries derive from that catalog while sample dashboard progress remains separate. The library filters its static catalog locally by search, difficulty, and preview status. Dynamic case routes render briefings from the catalog.

## Phase 5 browser SQL engine

`src/lib/sql` contains the DuckDB-WASM service. `database.ts` starts a dedicated Web Worker and in-memory database from the pinned, same-origin EH bundle in `public/duckdb`. `datasets.ts` seeds a selected investigation. `engine.ts` serializes initialization, loading and query operations, creates a fresh database on a case switch, and closes the connection and worker on disposal. `results.ts` converts Arrow columns and cells to UI-safe values. The engine contract lives in `src/types/sql-engine.ts`.

`src/data/investigations` holds the schema and fictional records for The Silent Platform and Harbor Lights. Both datasets have suspects, victims, witnesses, evidence, locations, interviews and access logs. No dataset or query is sent to a server.

Player queries must be read-only SELECT or WITH statements. They are wrapped in an outer SELECT with a 501-row limit, and the UI shows at most 500 rows. Each in-memory database has a 256 MB memory limit and external access disabled. These limits control ordinary browser use, but browser SQL is not a security boundary and there is no hard query timeout. Navigating away closes the worker. Graceful close steps are time bounded so a stalled connection cannot strand the worker. No progress is saved permanently.

## Phase 6 investigation workspace

The existing DuckDB-WASM service remains the only SQL execution engine. `src/components/investigation/investigation-workspace.tsx` owns the current case session, asynchronous dataset loading, query execution state, results, responsive panels, and per-tab history. `sql-editor.tsx` hosts CodeMirror 6 with SQL highlighting, schema-aware completion, line numbers, active line, auto-indentation, and keyboard shortcuts. The schema explorer queries `information_schema.columns` through the same engine after seeding, so it reflects actual tables. The service is disposed when the workspace unmounts.

Query history is stored in `sessionStorage` under the case ID and is limited to 25 unique queries. It is separate from progress and is cleared by the browser when the tab session ends. The reference sidebar starts collapsed on narrow screens and can be reopened from the toolbar. Its width is adjustable by dragging or arrow keys on the separator at wider widths. The results panel can be resized vertically.

## Phase 7 objective validation

`src/types/objectives.ts` defines objective metadata, expected result specifications, progress state, and feedback. `src/data/objectives.ts` contains public gameplay configurations for the two seeded cases, separate from their SQL datasets. `src/lib/objectives/validation.ts` is a pure result comparator and progression reducer. It maps columns by case-insensitive name and SQL type family, accepts different column order, compares duplicate rows as a multiset, and respects explicit result ordering. Empty, incorrect, and truncated results cannot complete a nonempty objective.

Running SQL does not change objective progress. The player explicitly checks a successful result against a selected unlocked objective. Correct results record the objective and its evidence, unlocking dependent steps. All mandatory objectives complete the case. Query errors leave objective progress untouched. Catalog and dashboard case statuses remain illustrative. Browser validation rules are visible to players and serve gameplay, not anti-cheat. No answers are sent to a server.

## Phase 8 progressive hints

`src/types/hints.ts` defines hint levels, metadata, and session state. `src/data/hints.ts` holds three authored hints for each playable objective. Content references only existing dataset tables and columns. `src/lib/hints/progression.ts` is a pure reveal reducer: it accepts only the next hint for the selected objective, prevents skips and repeats, and leaves other objectives' history intact. Its total revealed count is the length of that history; each objective's current level derives from its revealed hints. `HintPanel` shows locked levels, revealed content, a collapsible view, and reduced-motion-aware transitions. Hint reveals do not affect SQL results, validation, evidence, or case completion.

## Phase 9 rewards and Phase 10 persistence

`GameSessionProvider` in the root layout holds objective progress, hints, query metrics, XP awards, completion snapshots, and achievements. In guest mode these remain in React memory. After sign-in it loads saved case, objective, hint, and achievement rows from Supabase and refreshes after each mutation. Client navigation retains state, and authenticated reload restores it. Query text history remains a separate `sessionStorage` feature. `src/lib/game/session.ts` combines the existing objective validator and hint progression for guests. Repeated submissions of completed objectives cannot award XP again.

`src/lib/game/scoring.ts` defines the score and XP rules. A solved case has at most 1,000 points: 600 for completed mandatory objectives, up to 150 for hint efficiency, up to 150 for focused validation checks, and 100 for case completion. Each revealed hint reduces the hint part by 10, with a floor of 60. The first two result checks per mandatory objective are free; extra checks reduce the query part by 10 each, with a floor of 90. Ordinary SQL runs, including exploratory or invalid queries, do not reduce score. Their attempts are tracked separately. The final case score is frozen on completion.

Each objective awards 100 XP, plus 25 for no hints on that objective, 20 for completion within two result checks, and 20 for a correct first check. Case completion adds 200 XP. `levels.ts` uses cumulative XP with 250 XP per level and the six rank bands. `src/data/achievements.ts` defines the typed catalog and one-time criteria. Successful distinct SQL queries and JOIN queries drive two learning achievements; JOIN recognition is a gameplay heuristic, not SQL parsing or validation. The dashboard keeps its sample profile and case lists labeled as preview data and shows a separate live in-memory session record with actual achievement unlock states. The completion panel shows the frozen score breakdown, XP, level, metrics, and achievements earned during the case.

## Phase 10 database boundary

`supabase/migrations/202612220001_phase10.sql` creates auth-linked profiles, progress, achievements, sessions, and query fingerprints. A trigger initializes a profile and progress row for each Auth user. RLS allows authenticated users to read only their own rows. Direct writes to reward tables are revoked; the only client writable profile field is `display_name`. Three authenticated `SECURITY DEFINER` functions record attempts, reveal ordered hints, and check objective results. They lock the user's progress row so XP, case score, and achievement awards update atomically and cannot duplicate through simultaneous submissions. SQL query text and investigation datasets stay in DuckDB-WASM in the browser. Only structured result cells and query fingerprints go to Supabase.

The server result checker compares column names and type families, then counts structured rows as a multiset. It verifies objective IDs, prerequisites, completion state, and the score cap. Expected results are stored in a private schema. This is a gameplay integrity measure: because SQL executes in the browser, a modified client can forge result cells, fingerprints, or JOIN flags. It is not an anti-cheat security boundary. Achievement criteria based on distinct queries are per account after sign-in, while guest criteria are per browser session. Profile and progress migration setup and remote test steps are in `docs/DATABASE_SETUP.md`.

## Phase 11 leaderboard

The server calls `global_leaderboard` with bounded search and pagination parameters. The database computes global ranks before filtering, using persisted XP, completed case counts and a stable public UUID. The function exposes a limited JSON projection and derives the current position from the authenticated caller. No private table policies are broadened.

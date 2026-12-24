# Architecture

## Application shell

Next.js App Router renders routes and layout as server components by default. Small client components provide Motion transitions, account form interactions, and the error recovery action. Shared CSS tokens define the palette, typography, borders, and interaction styles. The navigation configuration supplies header links.

## Phase 2 account preview

The sign-in, sign-up, and password reset routes share a client form component. It uses native input constraints and local confirmation checks. Submitting a valid form displays a preview message. No credentials are transmitted or stored. Phase 10 is reserved for real authentication integration.

## Browser SQL boundary

`src/types/sql-engine.ts` defines the browser DuckDB-WASM engine contract. CodeMirror 6 is the editor. Investigation datasets and progress are separate; player SQL stays in the browser.

## Phase 3 dashboard preview

The dashboard route composes small server-rendered sections and a client-only daily prompt reveal. `src/data/dashboard.ts` owns the typed fictional sample data. Case previews and progress indicators are illustrative. No dashboard data is persisted and no case-solving or SQL execution occurs. The dashboard sidebar uses section anchors and collapses to a horizontally scrollable navigation row on smaller screens.

## Phase 4 case catalog

`src/data/cases.ts` owns typed fictional case definitions. Dashboard summaries derive from that catalog while sample dashboard progress remains separate. The library filters its static catalog locally by search, difficulty, and preview status. Dynamic case routes render briefings from the catalog.

## Phase 5 browser SQL engine

`src/lib/sql` contains the DuckDB-WASM service. `database.ts` starts a dedicated Web Worker and in-memory database from the pinned, same-origin EH bundle in `public/duckdb`. `datasets.ts` seeds a selected investigation. `engine.ts` serializes initialization, loading and query operations, creates a fresh database on a case switch, and closes the connection and worker on disposal. `results.ts` converts Arrow columns and cells to UI-safe values. The engine contract lives in `src/types/sql-engine.ts`.

`src/data/investigations` holds the schema and fictional records for The Silent Platform and Harbor Lights. Both datasets have suspects, victims, witnesses, evidence, locations, interviews and access logs. No dataset or query is sent to a server.

Player queries must be read-only SELECT or WITH statements. They are wrapped in an outer SELECT with a 501-row limit, and the UI shows at most 500 rows. Each in-memory database has a 256 MB memory limit and external access disabled. These limits control ordinary browser use, but browser SQL is not a security boundary and there is no hard query timeout. Navigating away closes the worker. No progress is saved.

## Phase 6 investigation workspace

The existing DuckDB-WASM service remains the only SQL execution engine. `src/components/investigation/investigation-workspace.tsx` owns the current case session, asynchronous dataset loading, query execution state, results, responsive panels, and per-tab history. `sql-editor.tsx` hosts CodeMirror 6 with SQL highlighting, schema-aware completion, line numbers, active line, auto-indentation, and keyboard shortcuts. The schema explorer queries `information_schema.columns` through the same engine after seeding, so it reflects actual tables. The service is disposed when the workspace unmounts.

Query history is stored in `sessionStorage` under the case ID and is limited to 25 unique queries. It is separate from progress and is cleared by the browser when the tab session ends. The reference sidebar starts collapsed on narrow screens and can be reopened from the toolbar. Its width is adjustable by dragging or arrow keys on the separator at wider widths. The results panel can be resized vertically.

## Phase 7 objective validation

`src/types/objectives.ts` defines objective metadata, expected result specifications, progress state, and feedback. `src/data/objectives.ts` contains public gameplay configurations for the two seeded cases, separate from their SQL datasets. `src/lib/objectives/validation.ts` is a pure result comparator and progression reducer. It maps columns by case-insensitive name and SQL type family, accepts different column order, compares duplicate rows as a multiset, and respects explicit result ordering. Empty, incorrect, and truncated results cannot complete a nonempty objective.

Running SQL does not change progress. The player explicitly checks a successful result against a selected unlocked objective. Correct results record the objective and its evidence, unlocking dependent steps. All mandatory objectives complete the case for the current workspace view. Query errors leave progress untouched. Progress is in React memory and resets on navigation or reload; catalog and dashboard preview statuses remain illustrative. Browser validation rules are visible to players and serve gameplay, not anti-cheat. No answers are sent to a server, and this phase adds no points or persistence.

## Phase 8 progressive hints

`src/types/hints.ts` defines hint levels, metadata, and session state. `src/data/hints.ts` holds three authored hints for each playable objective. Content references only existing dataset tables and columns. `src/lib/hints/progression.ts` is a pure reveal reducer: it accepts only the next hint for the selected objective, prevents skips and repeats, and leaves other objectives' history intact. The workspace owns one in-memory `HintProgress` for the case. Its total revealed count is the length of that history; each objective's current level derives from its revealed hints. `HintPanel` shows locked levels, revealed content, a collapsible view, and reduced-motion-aware transitions. Hint reveals do not affect SQL results, validation, evidence, or case completion. Reloading or leaving the workspace resets them.

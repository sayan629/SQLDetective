# Architecture

## Application shell

Next.js App Router renders routes and layout as server components by default. Small client components provide Motion transitions, account form interactions, and the error recovery action. Shared CSS tokens define the palette, typography, borders, and interaction styles. The navigation configuration supplies header links.

## Phase 2 account preview

The sign-in, sign-up, and password reset routes share a client form component. It uses native input constraints and local confirmation checks. Submitting a valid form displays a preview message. No credentials are transmitted or stored. Phase 10 is reserved for real authentication integration.

## Future SQL boundary

The type-only contract in `src/types/sql-engine.ts` describes loading an investigation, executing a query, and disposing of the engine. It has no runtime implementation yet.

A later approved phase will implement this contract with DuckDB-WASM in the browser and integrate CodeMirror 6 as the editor. Investigation datasets will be loaded separately from user progress. Player SQL will remain in the browser and will not be sent to Supabase.

## Phase 3 dashboard preview

The dashboard route composes small server-rendered sections and a client-only daily prompt reveal. `src/data/dashboard.ts` owns the typed fictional sample data. Case previews and progress indicators are illustrative. No dashboard data is persisted and no case-solving or SQL execution occurs. The dashboard sidebar uses section anchors and collapses to a horizontally scrollable navigation row on smaller screens.

## Phase 4 case catalog

`src/data/cases.ts` owns typed fictional case definitions. Dashboard summaries derive from that catalog while sample dashboard progress remains separate. The library filters its static catalog locally by search, difficulty, and preview status. Dynamic case routes render briefings from the catalog. Investigation handoff routes explain that the SQL workspace is scheduled for Phase 5. No SQL or case-solving state exists yet.

# Architecture

## Application shell

Next.js App Router renders routes and layout as server components by default. Small client components provide Motion transitions, account form interactions, and the error recovery action. Shared CSS tokens define the palette, typography, borders, and interaction styles. The navigation configuration supplies header links.

## Phase 2 account preview

The sign-in, sign-up, and password reset routes share a client form component. It uses native input constraints and local confirmation checks. Submitting a valid form displays a preview message. No credentials are transmitted or stored. Phase 10 is reserved for real authentication integration.

## Future SQL boundary

The type-only contract in `src/types/sql-engine.ts` describes loading an investigation, executing a query, and disposing of the engine. It has no runtime implementation yet.

A later approved phase will implement this contract with DuckDB-WASM in the browser and integrate CodeMirror 6 as the editor. Investigation datasets will be loaded separately from user progress. Player SQL will remain in the browser and will not be sent to Supabase.

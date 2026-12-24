# SQL Detective

Every Query Reveals a Clue.

Phases 1–9 established the site, case archive, browser SQL workspace, objectives, hints, and rewards. Phase 10 adds Supabase authentication and account-backed progress for the two playable Beginner cases. Without Supabase configuration, investigation gameplay remains a guest session in memory.

## Local setup

Use Node.js 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000.

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm start
pnpm test:objectives
pnpm test:hints
pnpm test:game
pnpm test:supabase-schema
```

## Stack

Next.js App Router, React, strict TypeScript, Tailwind CSS, Motion, Lucide React, and locally bundled Inter. pnpm manages dependencies. DuckDB-WASM 1.32.0 runs investigation SQL locally in the browser. CodeMirror 6 powers the editor. Supabase Auth, PostgreSQL, and RLS provide optional account-backed progress. For auth and persistence, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local` and apply the migration. See [database setup](docs/DATABASE_SETUP.md). No service-role key is used by the app.

## Structure

- `src/app` contains routes, global styles, metadata, and error pages.
- `src/components` contains shared layout, UI, and motion components.
- `src/config` contains site and navigation configuration.
- `src/lib` contains the DuckDB-WASM service, objective validator, hint progression, scoring, Supabase clients, and shared utilities.
- `src/data` contains case definitions, datasets, objectives, hints, and achievements.
- `src/types` contains SQL, objective, hint, and reward contracts.
- `public` contains static illustrations and icons.
- `docs` contains project and architecture documentation.
- `supabase/migrations` contains the versioned database schema and reward functions.

See [project overview](docs/PROJECT_OVERVIEW.md), [architecture](docs/ARCHITECTURE.md), and [implementation plan](docs/IMPLEMENTATION_PLAN.md).
Live Supabase test outcomes and remaining checks are in [Phase 10 verification](docs/PHASE10_LIVE_VERIFICATION.md).

## Browser SQL preview

Open `/cases/silent-platform/investigation` or `/cases/harbor/investigation`. The dataset loads automatically. Write a read-only SELECT query and run it with the button or Ctrl/Command + Enter. Ctrl/Command + Space opens suggestions. Check a successful result against the selected objective to record a discovery. Reveal optional hints one level at a time in Field guidance. Guest progress is in memory; authenticated progress is restored from Supabase after refresh. Query text history remains in this browser tab and can be cleared. The browser loads the pinned DuckDB worker and WASM assets from `/public/duckdb`. The first load downloads the WASM file (about 34 MB). Query text never goes to Supabase; structured result cells and fingerprints are submitted to the reward functions.

The score is capped at 1,000 per case: 600 objective points, 150 hint points, 150 focused-check points, and 100 completion points. Ordinary SQL exploration does not reduce the score. The completion view shows the earned breakdown; [architecture](docs/ARCHITECTURE.md) documents the formula and XP rules. The dashboard's sample profile and case lists remain labelled preview data. Its session record shows actual guest or saved account progress. The protected `/account` route shows saved profile and investigation history.

After `pnpm build`, start the app with `pnpm start`, then run `pnpm test:sql-browser` in another terminal. The browser test uses Chrome. Set `CHROME_PATH` if Chrome is installed elsewhere, and `SQL_TEST_URL` if the app is running on a different port.

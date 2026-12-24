# SQL Detective

Every Query Reveals a Clue.

Phase 1 established the application shell. Phase 2 completed the landing page and added sign-in, account creation, and password reset previews. Phase 3 adds a dashboard populated with fictional sample data. Phase 4 adds a filterable case archive and detailed case briefings. Phase 5 adds browser SQL execution for two Beginner cases through a small investigation preview. Account forms validate locally and do not save or send credentials. Cases and query execution are not available yet.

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
```

## Stack

Next.js App Router, React, strict TypeScript, Tailwind CSS, Motion, Lucide React, and locally bundled Inter. pnpm manages dependencies. DuckDB-WASM 1.32.0 is installed for local browser SQL execution. CodeMirror 6 and the full investigation workspace are planned for Phase 6. Real authentication integration is planned for Phase 10. No API keys or environment variables are required.

## Structure

- `src/app` contains routes, global styles, metadata, and error pages.
- `src/components` contains shared layout, UI, and motion components.
- `src/config` contains site and navigation configuration.
- `src/lib` contains shared utilities.
- `src/types` contains the future SQL service contract.
- `public` contains static illustrations and icons.
- `docs` contains project and architecture documentation.

See [project overview](docs/PROJECT_OVERVIEW.md), [architecture](docs/ARCHITECTURE.md), and [implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Browser SQL preview

Open `/cases/silent-platform/investigation` or `/cases/harbor/investigation` and select **Load case dataset**. Then run a read-only SELECT query. The browser loads the pinned DuckDB worker and WASM assets from `/public/duckdb`. The first load downloads the WASM file (about 34 MB). No query is sent to an API.

After `pnpm build`, start the app with `pnpm start`, then run `pnpm test:sql-browser` in another terminal. The browser test uses Chrome. Set `CHROME_PATH` if Chrome is installed elsewhere, and `SQL_TEST_URL` if the app is running on a different port.

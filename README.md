# SQL Detective

Every Query Reveals a Clue.

Phase 1 established the application shell. Phase 2 completed the landing page and added sign-in, account creation, and password reset previews. Phase 3 adds a dashboard populated with fictional sample data. Phase 4 adds a filterable case archive, detailed case briefings, and an investigation handoff preview. Account forms validate locally and do not save or send credentials. Cases and query execution are not available yet.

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

Next.js App Router, React, strict TypeScript, Tailwind CSS, Motion, Lucide React, and locally bundled Inter. pnpm manages dependencies. CodeMirror 6 and DuckDB-WASM are planned for a later approved phase. Real authentication integration is planned for Phase 10. None are installed in Phase 2.

## Structure

- `src/app` contains routes, global styles, metadata, and error pages.
- `src/components` contains shared layout, UI, and motion components.
- `src/config` contains site and navigation configuration.
- `src/lib` contains shared utilities.
- `src/types` contains the future SQL service contract.
- `public` contains static illustrations and icons.
- `docs` contains project and architecture documentation.

See [project overview](docs/PROJECT_OVERVIEW.md), [architecture](docs/ARCHITECTURE.md), and [implementation plan](docs/IMPLEMENTATION_PLAN.md).

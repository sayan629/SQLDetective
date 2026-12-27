# SQL worker lifecycle

Each `BrowserSqlEngine` owns one in-memory DuckDB database at a time. Operations
are serialized. Changing investigations closes the previous database and creates
a separate worker and database.

## Deadlines

`SQL_WORKER_DEADLINES` in `src/lib/sql/engine.ts` sets the defaults. Constructor
options `initializationMs` and `queryMs` can override them for a specific engine.

| Operation                          | Default                    | Purpose                                                                         |
| ---------------------------------- | -------------------------- | ------------------------------------------------------------------------------- |
| Initialization and dataset loading | 60 seconds                 | Allows for a cold WASM download and seeding on slower devices.                  |
| SQL execution                      | 30 seconds                 | Allows ordinary investigation queries while bounding expensive work.            |
| Graceful close                     | 1.2 seconds per close step | Bounds connection close and DuckDB termination before the worker is terminated. |

Deadlines begin when an operation starts, excluding time spent waiting in the
queue. Browser timers can be delayed by a suspended tab or a blocked main thread.
The DuckDB memory limit remains 256 MB.

`closeDatabase` accepts a grace duration, with
`SQL_WORKER_CLOSE_GRACE_MS` as its default.

## Cancellation and recovery

DuckDB-WASM 1.32.0 exposes `AsyncDuckDBConnection.cancelSent()`, which posts a
pending-query cancellation request to the worker. The current `query()` path
uses `runQuery()`, and a blocked worker may not process a cancellation message.
On query timeout the engine requests cancellation without waiting and terminates
the worker. Initialization timeout and disposal during active work also terminate
the worker. Pending operations reject through the engine's abort signal, even if
DuckDB's own promises never settle. The abandoned engine cannot be reused.

The workspace's Retry action creates a fresh engine and reloads the case locally.
It retains the SQL editor draft after a query timeout. Normal SQL errors leave a
healthy worker available for the next query. Idle disposal attempts a bounded
graceful close before terminating the worker.

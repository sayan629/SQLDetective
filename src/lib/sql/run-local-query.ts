import type { QueryResult } from "../../types/sql-engine";

interface LocalQueryRun {
  execute: () => Promise<QueryResult>;
  isActive: () => boolean;
  onResult: (result: QueryResult, duration: number) => void;
  onError: (error: unknown, duration: number) => void;
  recordActivity: (successful: boolean) => Promise<void>;
  onActivityStart: () => void;
  onActivitySettled: (successful: boolean) => void;
  now?: () => number;
}

// Only local execution determines the returned promise and the SQL output.
export async function runLocalQuery(run: LocalQueryRun): Promise<void> {
  const now = run.now ?? (() => performance.now());
  const started = now();
  let outcome:
    { ok: true; result: QueryResult } | { ok: false; error: unknown };
  try {
    outcome = { ok: true, result: await run.execute() };
  } catch (error) {
    outcome = { ok: false, error };
  }
  if (!run.isActive()) return;
  if (outcome.ok) run.onResult(outcome.result, now() - started);
  else run.onError(outcome.error, now() - started);

  run.onActivityStart();
  // A synchronous throw and a rejected request both become sync failures.
  void Promise.resolve()
    .then(() => run.recordActivity(outcome.ok))
    .then(
      () => {
        if (run.isActive()) run.onActivitySettled(true);
      },
      () => {
        if (run.isActive()) run.onActivitySettled(false);
      },
    );
}

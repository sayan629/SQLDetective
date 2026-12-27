import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runLocalQuery } from "../src/lib/sql/run-local-query.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const rows = {
  columns: [{ name: "name", type: "Utf8" }],
  rows: [["Ada"]],
  truncated: false,
  rowLimit: 500,
};

function harness(execute, recordActivity) {
  const events = [];
  const settled = deferred();
  let active = true;
  let time = 0;
  return {
    events,
    settled: settled.promise,
    deactivate: () => {
      active = false;
    },
    run: () =>
      runLocalQuery({
        execute,
        recordActivity,
        isActive: () => active,
        now: () => (time += 10),
        onResult: (result, duration) =>
          events.push(["result", result, duration]),
        onError: (error, duration) =>
          events.push(["sql-error", error, duration]),
        onActivityStart: () => events.push(["sync-start"]),
        onActivitySettled: (ok) => {
          events.push(["sync-settled", ok]);
          settled.resolve(ok);
        },
      }),
  };
}

test("local results and duration precede delayed telemetry", async () => {
  const activity = deferred();
  const calls = [];
  const h = harness(
    async () => rows,
    (ok) => {
      calls.push(ok);
      return activity.promise;
    },
  );
  await h.run();
  assert.deepEqual(h.events, [["result", rows, 10], ["sync-start"]]);
  assert.deepEqual(calls, [true]);
  activity.resolve();
  assert.equal(await h.settled, true);
});

test("telemetry rejection leaves successful SQL output intact", async () => {
  const activity = deferred();
  const h = harness(
    async () => rows,
    () => activity.promise,
  );
  await h.run();
  activity.reject(new Error("offline"));
  assert.equal(await h.settled, false);
  assert.deepEqual(h.events, [
    ["result", rows, 10],
    ["sync-start"],
    ["sync-settled", false],
  ]);
});

test("a synchronous offline failure is isolated from local execution", async () => {
  const h = harness(
    async () => rows,
    () => {
      throw new Error("offline");
    },
  );
  await h.run();
  assert.equal(await h.settled, false);
  assert.equal(h.events[0][0], "result");
});

test("invalid SQL reports the local error and records an unsuccessful attempt", async () => {
  const error = new Error("Parser Error");
  const activity = deferred();
  const calls = [];
  const h = harness(
    async () => {
      throw error;
    },
    (ok) => {
      calls.push(ok);
      return activity.promise;
    },
  );
  await h.run();
  assert.deepEqual(h.events[0], ["sql-error", error, 10]);
  assert.deepEqual(calls, [false]);
  activity.resolve();
  await h.settled;
});

test("empty results are delivered as successful local results", async () => {
  const empty = { ...rows, rows: [] };
  const h = harness(
    async () => empty,
    async () => {},
  );
  await h.run();
  assert.deepEqual(h.events[0], ["result", empty, 10]);
  assert.equal(await h.settled, true);
});

test("older pending telemetry cannot replace a newer query result", async () => {
  const first = deferred();
  const a = harness(
    async () => rows,
    () => first.promise,
  );
  const newer = { ...rows, rows: [["Grace"]] };
  const b = harness(
    async () => newer,
    async () => {},
  );
  const outputs = [];
  await a.run();
  outputs.push(a.events[0][1]);
  await b.run();
  outputs.push(b.events[0][1]);
  await b.settled;
  first.reject(new Error("late failure"));
  await a.settled;
  assert.deepEqual(outputs.at(-1), newer);
  assert.equal(a.events.filter(([kind]) => kind === "result").length, 1);
});

test("an unmounted workspace ignores late execution and telemetry", async () => {
  const execution = deferred();
  let recorded = false;
  const h = harness(
    () => execution.promise,
    async () => {
      recorded = true;
    },
  );
  const running = h.run();
  h.deactivate();
  execution.resolve(rows);
  await running;
  assert.deepEqual(h.events, []);
  assert.equal(recorded, false);

  const activity = deferred();
  const pending = harness(
    async () => rows,
    () => activity.promise,
  );
  await pending.run();
  pending.deactivate();
  activity.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(
    pending.events.some(([kind]) => kind === "sync-settled"),
    false,
  );
});

test("telemetry retains its restricted payload and cannot award rewards", () => {
  const provider = readFileSync(
    new URL(
      "../src/components/shared/game-session-provider.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const record = provider.slice(
    provider.indexOf("  const recordQuery ="),
    provider.indexOf("  const reveal ="),
  );
  assert.match(record, /record_query_attempt/);
  assert.match(record, /p_fingerprint: fingerprint/);
  assert.doesNotMatch(
    record,
    /await refresh\(\)|p_rows:|p_sql:|submitVerifiedObjective/,
  );
  const migration = readFileSync(
    new URL(
      "../supabase/migrations/202612250004_authoritative_reward_submission.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const start = migration.indexOf(
    "create or replace function public.record_query_attempt(",
  );
  assert.ok(start >= 0);
  const end = migration.indexOf("\n$$;", start);
  assert.ok(end > start);
  const telemetry = migration.slice(start, end);
  assert.match(telemetry, /sql_attempts=sql_attempts\+1/);
  assert.doesNotMatch(
    telemetry,
    /update public\.user_progress|insert into private\.reward_events|insert into public\.user_achievements/,
  );
  assert.match(provider, /await submitVerifiedObjective\(/);
});

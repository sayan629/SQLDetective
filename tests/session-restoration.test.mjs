import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = specifier.startsWith("@/")
      ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url)
      : specifier.startsWith(".") && context.parentURL?.startsWith("file:")
        ? new URL(`${specifier}.ts`, context.parentURL)
        : null;
    if (url) {
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
      const index = new URL(url.href.replace(/\.ts$/, "/index.ts"));
      if (existsSync(fileURLToPath(index)))
        return { url: index.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { SessionRestorer } =
  await import("../src/lib/supabase/session-restorer.ts");
const { loadPersistedGame } = await import("../src/lib/supabase/progress.ts");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const game = (marker = "empty") => ({
  cases: {},
  unlockedAchievementIds: [],
  marker,
});

function setup(load, verify = async () => {}) {
  const snapshots = [];
  const restorer = new SessionRestorer(
    { userId: null, mode: "loading", state: game(), syncError: "" },
    {
      empty: () => game(),
      verify,
      load,
      publish: (snapshot) => snapshots.push(snapshot),
    },
  );
  return { restorer, snapshots };
}

test("simultaneous restoration shares verification and loading", async () => {
  const pending = deferred();
  let verifies = 0;
  let loads = 0;
  const { restorer } = setup(
    () => {
      loads++;
      return pending.promise;
    },
    async () => {
      verifies++;
    },
  );
  const first = restorer.observe("A");
  assert.equal(restorer.observe("A"), first);
  await tick();
  assert.equal(verifies, 1);
  assert.equal(loads, 1);
  pending.resolve(game("A"));
  await first;
  assert.equal(restorer.snapshot.mode, "authenticated");
  await restorer.observe("A");
  assert.equal(loads, 1);
});

test("switching accounts rejects late responses and clears old progress immediately", async () => {
  const a = deferred();
  const b = deferred();
  const { restorer, snapshots } = setup((id) =>
    id === "A" ? a.promise : b.promise,
  );
  const first = restorer.observe("A");
  const rejected = assert.rejects(first, /session changed/);
  await tick();
  const second = restorer.observe("B");
  assert.equal(restorer.snapshot.state.marker, "empty");
  b.resolve(game("B"));
  await second;
  a.resolve(game("A"));
  await rejected;
  assert.equal(restorer.snapshot.state.marker, "B");
  assert.ok(!snapshots.some((s) => s.userId === "B" && s.state.marker === "A"));
});

test("sign-out invalidates pending restoration and clears account data", async () => {
  const pending = deferred();
  const { restorer } = setup(() => pending.promise);
  const first = restorer.observe("A");
  const rejected = assert.rejects(first, /session changed/);
  await tick();
  await restorer.observe(null);
  pending.resolve(game("A"));
  await rejected;
  assert.equal(restorer.snapshot.mode, "guest");
  assert.equal(restorer.snapshot.state.marker, "empty");
});

test("a late refresh cannot overwrite a newly signed-in account", async () => {
  const pending = deferred();
  let reads = 0;
  const { restorer } = setup((id) => {
    reads++;
    return reads === 2 ? pending.promise : Promise.resolve(game(id));
  });
  await restorer.observe("A");
  const refresh = restorer.refresh();
  const rejected = assert.rejects(refresh, /session changed/);
  await tick();
  await restorer.observe("B");
  pending.resolve(game("A"));
  await rejected;
  assert.equal(restorer.snapshot.userId, "B");
  assert.equal(restorer.snapshot.state.marker, "B");
});

test("verification failure does not load progress and can be retried", async () => {
  let offline = true;
  let loads = 0;
  const { restorer } = setup(
    async () => {
      loads++;
      return game("A");
    },
    async () => {
      if (offline) throw new Error("auth unavailable");
    },
  );
  await assert.rejects(restorer.observe("A"), /auth unavailable/);
  assert.equal(loads, 0);
  assert.equal(restorer.snapshot.mode, "error");
  assert.equal(restorer.snapshot.userId, "A");
  offline = false;
  await restorer.observe("A");
  assert.equal(loads, 1);
  assert.equal(restorer.snapshot.mode, "authenticated");
});

test("temporary failure is not a sign-out and can recover", async () => {
  let offline = true;
  const { restorer } = setup(async () => {
    if (offline) throw new Error("offline");
    return game("A");
  });
  await assert.rejects(restorer.observe("A"), /offline/);
  assert.equal(restorer.snapshot.mode, "error");
  assert.equal(restorer.snapshot.userId, "A");
  offline = false;
  await restorer.observe("A");
  offline = true;
  await assert.rejects(restorer.refresh(), /offline/);
  assert.equal(restorer.snapshot.mode, "authenticated");
  assert.equal(restorer.snapshot.state.marker, "A");
  offline = false;
  await restorer.refresh();
  assert.equal(restorer.snapshot.syncError, "");
});

test("overlapping mutation refreshes share a trailing post-mutation read", async () => {
  const firstRead = deferred();
  const secondRead = deferred();
  let loads = 0;
  const { restorer } = setup(() => {
    loads++;
    return loads === 1
      ? Promise.resolve(game("initial"))
      : loads === 2
        ? firstRead.promise
        : secondRead.promise;
  });
  await restorer.observe("A");
  const first = restorer.refresh();
  await tick();
  const second = restorer.refresh();
  assert.equal(restorer.refresh(), second);
  firstRead.resolve(game("before mutation"));
  await first;
  await tick();
  assert.equal(loads, 3);
  secondRead.resolve(game("after mutation"));
  await second;
  assert.equal(restorer.snapshot.state.marker, "after mutation");
});

test("failed trailing refresh does not permanently block retry", async () => {
  const pending = deferred();
  let loads = 0;
  const { restorer } = setup(() => {
    loads++;
    return loads === 2 ? pending.promise : Promise.resolve(game("A"));
  });
  await restorer.observe("A");
  const first = restorer.refresh();
  const second = restorer.refresh();
  const failures = Promise.all([
    assert.rejects(first, /offline/),
    assert.rejects(second, /offline/),
  ]);
  pending.reject(new Error("offline"));
  await failures;
  await restorer.refresh();
  assert.equal(loads, 3);
});

test("progress reads are scoped to the user and reconstructed in order", async () => {
  const calls = [];
  const rows = {
    case_progress: [
      {
        case_id: "silent-platform",
        status: "completed",
        score: 950,
        xp_earned: 950,
        sql_attempts: 4,
        validation_attempts: 2,
        hint_count: 1,
      },
    ],
    objective_progress: [
      {
        case_id: "silent-platform",
        objective_id: "first",
        status: "completed",
        hints_revealed: 1,
        validation_attempts: 1,
        xp_awarded: 100,
      },
      {
        case_id: "silent-platform",
        objective_id: "second",
        status: "completed",
        hints_revealed: 0,
        validation_attempts: 1,
        xp_awarded: 100,
      },
    ],
    user_achievements: [
      { achievement_id: "first-discovery", case_id: "silent-platform" },
    ],
  };
  const client = {
    from(table) {
      return {
        select() {
          return {
            eq(column, id) {
              calls.push([table, column, id]);
              return Promise.resolve({ data: rows[table], error: null });
            },
          };
        },
      };
    },
  };
  const state = await loadPersistedGame(client, "account-A");
  assert.deepEqual(
    calls.map((call) => call.slice(1)),
    Array(3).fill(["user_id", "account-A"]),
  );
  const session = state.cases["silent-platform"];
  assert.deepEqual(session.progress.completedObjectiveIds, ["first", "second"]);
  assert.deepEqual(session.hints.revealedHintIds, ["first-hint-1"]);
  assert.equal(session.completion.xpEarned, 950);
  assert.deepEqual(state.unlockedAchievementIds, ["first-discovery"]);
});

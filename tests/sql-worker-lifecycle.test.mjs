import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Resolve the application's TypeScript aliases for the Node test runner.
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

const { BrowserSqlEngine } = await import("../src/lib/sql/engine.ts");
const { SqlWorkerError } = await import("../src/lib/sql/lifecycle.ts");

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
const table = {
  schema: { fields: [{ name: "name", type: "VARCHAR" }] },
  numRows: 1,
  getChildAt: () => ({ get: () => "Ada" }),
};
const doc = {
  tables: [
    {
      name: "suspects",
      columns: [{ name: "name", type: "VARCHAR" }],
      rows: [["Ada"]],
      references: [],
    },
  ],
};

function fixture({ open, query } = {}) {
  const timers = new Map();
  const handles = [];
  let nextTimer = 0;
  const dependencies = {
    setTimer(callback, ms) {
      const id = ++nextTimer;
      timers.set(id, { callback, ms });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    async open(signal) {
      if (open) return open(signal);
      const handle = {
        terminated: 0,
        closed: 0,
        cancelled: 0,
        statements: [],
        connection: {
          async query(sql) {
            handle.statements.push(sql);
            if (sql.startsWith("SELECT * FROM ("))
              return query ? query(sql) : table;
            return table;
          },
          async cancelSent() {
            handle.cancelled++;
            return false;
          },
        },
      };
      handles.push(handle);
      return handle;
    },
    async close(handle) {
      if (handle) handle.closed++;
    },
    terminate(handle) {
      handle.terminated++;
    },
  };
  const engine = new BrowserSqlEngine({
    initializationMs: 60000,
    queryMs: 30000,
    dependencies,
  });
  function fire(ms) {
    const entry = [...timers.entries()].find(([, timer]) => timer.ms === ms);
    assert.ok(entry, `No ${ms}ms timer`);
    timers.delete(entry[0]);
    entry[1].callback();
  }
  return { engine, handles, timers, fire };
}

const timeout = (code) => (error) =>
  error instanceof SqlWorkerError && error.code === code;

test("initialization and normal queries complete and close gracefully", async () => {
  const f = fixture();
  await f.engine.initialize();
  assert.equal(f.engine.status, "ready");
  await f.engine.loadInvestigation("case-a", doc);
  assert.equal(f.handles[0].closed, 1);
  const result = await f.engine.execute("SELECT name FROM suspects");
  assert.deepEqual(result.rows, [["Ada"]]);
  assert.equal(f.timers.size, 0);
  await f.engine.dispose();
  assert.equal(f.handles[1].closed, 1);
  assert.equal(f.engine.status, "disposed");
});

test("initialization deadline rejects and terminates a late worker", async () => {
  const late = deferred();
  let signal;
  const handle = { terminated: 0 };
  const f = fixture({
    open: (s) => {
      signal = s;
      return late.promise;
    },
  });
  const initializing = f.engine.initialize();
  const rejected = assert.rejects(
    initializing,
    timeout("initialization_timeout"),
  );
  await tick();
  f.fire(60000);
  await rejected;
  assert.equal(signal.aborted, true);
  late.resolve(handle);
  await tick();
  assert.equal(handle.terminated, 1);
  assert.equal(f.engine.status, "error");
  await f.engine.dispose();
});

test("query timeout terminates the worker and rejects queued work", async () => {
  const late = deferred();
  const f = fixture({ query: () => late.promise });
  await f.engine.loadInvestigation("case-a", doc);
  const first = f.engine.execute("SELECT 1");
  const second = f.engine.execute("SELECT 2");
  const checks = Promise.all([
    assert.rejects(first, timeout("query_timeout")),
    assert.rejects(second, timeout("query_timeout")),
  ]);
  await tick();
  f.fire(30000);
  await checks;
  assert.equal(f.handles[0].cancelled, 1);
  assert.equal(f.handles[0].terminated, 1);
  assert.equal(f.engine.status, "error");
  await assert.rejects(f.engine.execute("SELECT 3"), timeout("query_timeout"));
  late.resolve(table);
  await tick();
  assert.equal(f.engine.status, "error");
  await f.engine.dispose();
});

test("disposal rejects running and queued work immediately and is idempotent", async () => {
  const late = deferred();
  const f = fixture({ query: () => late.promise });
  await f.engine.loadInvestigation("case-a", doc);
  const first = f.engine.execute("SELECT 1");
  const second = f.engine.execute("SELECT 2");
  const checks = Promise.all([
    assert.rejects(first, timeout("disposed")),
    assert.rejects(second, timeout("disposed")),
  ]);
  await tick();
  const disposal = f.engine.dispose();
  assert.equal(f.engine.dispose(), disposal);
  assert.equal(f.engine.status, "disposed");
  await disposal;
  await checks;
  assert.equal(f.handles[0].terminated, 1);
  late.resolve(table);
  await tick();
  assert.equal(f.engine.status, "disposed");
});

test("disposal during initialization cannot revive the engine", async () => {
  const late = deferred();
  const handle = { terminated: 0 };
  const f = fixture({ open: () => late.promise });
  const initializing = f.engine.initialize();
  const rejected = assert.rejects(initializing, timeout("disposed"));
  await tick();
  await f.engine.dispose();
  await rejected;
  late.resolve(handle);
  await tick();
  assert.equal(handle.terminated, 1);
  assert.equal(f.engine.status, "disposed");
});

test("a fresh engine and separate case databases work after abandonment", async () => {
  const late = deferred();
  const old = fixture({ query: () => late.promise });
  await old.engine.loadInvestigation("case-a", doc);
  const running = old.engine.execute("SELECT 1");
  const rejected = assert.rejects(running, timeout("query_timeout"));
  await tick();
  old.fire(30000);
  await rejected;
  const fresh = fixture();
  await fresh.engine.loadInvestigation("case-a", doc);
  await fresh.engine.execute("SELECT name FROM suspects");
  await fresh.engine.loadInvestigation("case-b", doc);
  assert.notEqual(fresh.handles[0], fresh.handles[1]);
  assert.equal(fresh.handles[0].closed, 1);
  assert.equal(fresh.engine.activeInvestigation, "case-b");
  await fresh.engine.dispose();
  await old.engine.dispose();
});

test("ordinary SQL errors do not terminate a healthy worker", async () => {
  const f = fixture({
    query: () => {
      throw new Error("Parser Error");
    },
  });
  await f.engine.loadInvestigation("case-a", doc);
  await assert.rejects(f.engine.execute("SELECT bad"), /Parser Error/);
  assert.equal(f.engine.status, "ready");
  assert.equal(f.handles[0].terminated, 0);
  assert.equal(f.timers.size, 0);
  await f.engine.dispose();
});

test("a completed query clears its deadline before subsequent work", async () => {
  const f = fixture();
  await f.engine.loadInvestigation("case-a", doc);
  await f.engine.execute("SELECT 1");
  assert.equal(f.timers.size, 0);
  assert.equal(f.handles[0].terminated, 0);
  await f.engine.execute("SELECT 2");
  await f.engine.dispose();
  assert.equal(f.handles[0].closed, 1);
});

test("a stalled dataset seed is bounded by the initialization deadline", async () => {
  const late = deferred();
  // Use a managed dataset whose first statement never settles.
  const handle = {
    terminated: 0,
    connection: { query: () => late.promise },
  };
  const seeding = fixture({ open: async () => handle });
  const loading = seeding.engine.loadInvestigation("case-a", doc);
  const rejected = assert.rejects(loading, timeout("initialization_timeout"));
  await tick();
  seeding.fire(60000);
  await rejected;
  assert.equal(handle.terminated, 1);
  late.resolve(table);
  await tick();
  assert.equal(seeding.engine.activeInvestigation, null);
  await seeding.engine.dispose();
});

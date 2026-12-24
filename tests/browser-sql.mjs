import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const base = process.env.SQL_TEST_URL ?? "http://127.0.0.1:3000";
const chromePath =
  process.env.CHROME_PATH ??
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9400 + Math.floor(Math.random() * 400);
const browser = spawn(
  chromePath,
  [
    "--headless",
    "--disable-gpu",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), "sql-detective-test-"))}`,
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" },
);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
try {
  let pages;
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      break;
    } catch {
      await wait(250);
    }
  }
  assert.ok(pages, "Chrome did not start");
  socket = new WebSocket(
    pages.find((page) => page.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      resolve(message.result);
    }
  };
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const next = ++id;
      pending.set(next, resolve);
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  const evaluate = async (expression) =>
    (await call("Runtime.evaluate", { expression, returnByValue: true })).result
      .value;
  const until = async (expression, timeoutMs = 60000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const value = await evaluate(expression);
      if (value) return value;
      await wait(150);
    }
    throw Error(`Timed out waiting for ${expression}`);
  };
  await call("Page.addScriptToEvaluateOnNewDocument", {
    source:
      "window.__duckdbWorkerTerminations=0;const originalTerminate=Worker.prototype.terminate;Worker.prototype.terminate=function(){window.__duckdbWorkerTerminations++;return originalTerminate.call(this)};",
  });
  await call("Page.navigate", {
    url: `${base}/cases/silent-platform/investigation`,
  });
  await until("document.querySelector('.engine-toolbar button') !== null");
  await wait(1500);
  await evaluate("document.querySelector('.engine-toolbar button').click()");
  await until(
    "document.querySelector('.engine-status')?.textContent.includes('ready') || document.querySelector('.engine-status')?.textContent.includes('error')",
  );
  assert.match(
    await evaluate("document.querySelector('.engine-status').textContent"),
    /ready/,
  );
  console.log("PASS initialization and schema seeding");

  async function runSql(sql) {
    await evaluate("document.querySelector('#sql-query').focus()");
    await call("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "a",
      code: "KeyA",
      modifiers: 2,
      windowsVirtualKeyCode: 65,
    });
    await call("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      modifiers: 2,
      windowsVirtualKeyCode: 65,
    });
    await call("Input.insertText", { text: sql });
    await evaluate("document.querySelector('.engine-query button').click()");
    await until(
      "document.querySelector('.engine-result-summary') !== null || document.querySelector('.form-error') !== null",
    );
    return JSON.parse(
      await evaluate(
        "JSON.stringify({rows:[...document.querySelectorAll('.engine-results tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent)),error:document.querySelector('.form-error')?.textContent||null,empty:!!document.querySelector('.engine-empty')})",
      ),
    );
  }
  const cases = [
    ["SELECT", "SELECT name FROM suspects LIMIT 1", "Iris Chen"],
    [
      "WHERE",
      "SELECT name FROM suspects WHERE role = 'Dispatcher'",
      "Iris Chen",
    ],
    [
      "ORDER BY",
      "SELECT name FROM suspects ORDER BY name DESC LIMIT 1",
      "Owen Marsh",
    ],
    ["LIMIT", "SELECT name FROM suspects ORDER BY id LIMIT 1", "Iris Chen"],
    [
      "GROUP BY and HAVING",
      "SELECT location_id, COUNT(*) AS visits FROM access_logs GROUP BY location_id HAVING COUNT(*) > 1 ORDER BY visits DESC",
      "2",
    ],
    [
      "INNER JOIN",
      "SELECT s.name FROM suspects s INNER JOIN evidence e ON e.suspect_id = s.id WHERE e.id = 1",
      "Iris Chen",
    ],
    [
      "LEFT JOIN",
      "SELECT s.name FROM suspects s LEFT JOIN evidence e ON e.suspect_id = s.id ORDER BY s.id LIMIT 1",
      "Iris Chen",
    ],
    ["aggregate", "SELECT COUNT(*) AS total FROM witnesses", "3"],
    [
      "subquery",
      "SELECT name FROM suspects WHERE id IN (SELECT suspect_id FROM evidence WHERE id = 4)",
      "Caleb Moss",
    ],
  ];
  for (const [label, sql, expected] of cases) {
    const result = await runSql(sql);
    assert.equal(result.error, null, `${label} failed`);
    assert.equal(result.rows[0]?.[0], expected, label);
    console.log(`PASS ${label}`);
  }
  const capped = await runSql("SELECT i FROM range(0, 700) t(i)");
  assert.equal(capped.rows.length, 500);
  assert.match(
    await evaluate(
      "document.querySelector('.engine-result-summary').textContent",
    ),
    /limited to 500/,
  );
  assert.match(
    await evaluate(
      "document.querySelector('.engine-table-scroll th').textContent",
    ),
    /i/,
  );
  console.log("PASS row cap and column metadata");
  const empty = await runSql("SELECT name FROM suspects WHERE id = 999");
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.empty, true);
  console.log("PASS empty result");
  const invalid = await runSql("SELECT missing_column FROM suspects");
  assert.match(invalid.error, /missing_column/i);
  console.log("PASS invalid SQL");
  const write = await runSql("DROP TABLE suspects");
  assert.match(write.error, /read-only/i);
  console.log("PASS read-only guard");
  await call("Page.navigate", { url: `${base}/cases/harbor/investigation` });
  await until("document.querySelector('.engine-toolbar button') !== null");
  await wait(1500);
  await evaluate("document.querySelector('.engine-toolbar button').click()");
  await until(
    "document.querySelector('.engine-status')?.textContent.includes('ready')",
  );
  const harbor = await runSql("SELECT name FROM victims");
  assert.equal(harbor.rows[0]?.[0], "Darren Pike");
  const noLeak = await runSql(
    "SELECT name FROM suspects WHERE name = 'Iris Chen'",
  );
  assert.equal(noLeak.rows.length, 0);
  console.log("PASS isolated dataset switching");
  const beforeTargets = (await call("Target.getTargets")).targetInfos.filter(
    (target) => target.type === "worker",
  ).length;
  await evaluate("document.querySelector('.handoff-card a').click()");
  await until("document.querySelector('.engine-preview') === null");
  await wait(500);
  const afterTargets = (await call("Target.getTargets")).targetInfos.filter(
    (target) => target.type === "worker",
  ).length;
  assert.ok(
    beforeTargets >= 1 && afterTargets === 0,
    `worker targets ${beforeTargets} -> ${afterTargets}`,
  );
  console.log("PASS worker cleanup on navigation");
  for (const [label, width, height] of [
    ["desktop", 1440, 1000],
    ["tablet", 800, 1000],
    ["mobile", 390, 844],
  ]) {
    await call("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: label === "mobile",
    });
    await call("Page.navigate", {
      url: `${base}/cases/silent-platform/investigation`,
    });
    await until("document.querySelector('.engine-preview') !== null");
    const dimensions = JSON.parse(
      await evaluate(
        "JSON.stringify({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth})",
      ),
    );
    assert.ok(
      dimensions.scrollWidth <= dimensions.viewport,
      `${label} has horizontal overflow`,
    );
    console.log(`PASS ${label} layout`);
  }
} finally {
  socket?.close();
  browser.kill();
}

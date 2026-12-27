import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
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
const diagnostics = [];
const record = (kind, detail) => {
  const entry = `${kind}: ${String(detail)
    .replace(
      /([?&](?:id|token|key|code|access_token)=)[^\s'"&]+/gi,
      "$1[redacted]",
    )
    .slice(0, 1200)}`;
  if (diagnostics.at(-1) === entry) return;
  diagnostics.push(entry);
  if (diagnostics.length > 100) diagnostics.shift();
};
const safeUrl = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[unavailable URL]";
  }
};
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
  const requests = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const params = message.params;
    if (message.method === "Runtime.exceptionThrown")
      record(
        "exception",
        params.exceptionDetails.exception?.description ??
          params.exceptionDetails.text,
      );
    if (
      message.method === "Runtime.consoleAPICalled" &&
      ["error", "warning", "assert"].includes(params.type)
    )
      record(
        `console ${params.type}`,
        params.args
          .map((arg) => arg.description ?? arg.value ?? arg.type)
          .join(" "),
      );
    if (
      message.method === "Log.entryAdded" &&
      ["error", "warning"].includes(params.entry.level)
    )
      record(`log ${params.entry.level}`, params.entry.text);
    if (message.method === "Network.requestWillBeSent")
      requests.set(
        `${message.sessionId ?? "page"}:${params.requestId}`,
        safeUrl(params.request.url),
      );
    if (message.method === "Network.loadingFailed") {
      const key = `${message.sessionId ?? "page"}:${params.requestId}`;
      record(
        "network failure",
        `${requests.get(key) ?? "unknown request"} ${params.errorText}`,
      );
    }
    if (
      message.method === "Network.responseReceived" &&
      /\/duckdb\//.test(params.response.url)
    )
      record(
        "DuckDB response",
        `${safeUrl(params.response.url)} ${params.response.status} ${params.response.mimeType}`,
      );
    if (
      message.method === "Network.responseReceived" &&
      params.response.status >= 400
    )
      record(
        "HTTP error",
        `${safeUrl(params.response.url)} ${params.response.status}`,
      );
    if (message.method === "Target.attachedToTarget") {
      record(
        "target",
        `${params.targetInfo.type} ${safeUrl(params.targetInfo.url)}`,
      );
      if (params.targetInfo.type === "worker") {
        for (const method of [
          "Runtime.enable",
          "Log.enable",
          "Network.enable",
        ]) {
          void call(method, {}, params.sessionId).catch((error) =>
            record("worker diagnostics", error.message),
          );
        }
      }
    }
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      if (message.error) resolve.reject(new Error(message.error.message));
      else resolve.resolve(message.result);
    }
  };
  const call = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const next = ++id;
      pending.set(next, { resolve, reject });
      socket.send(
        JSON.stringify({
          id: next,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  const evaluate = async (expression) =>
    (await call("Runtime.evaluate", { expression, returnByValue: true })).result
      .value;
  await call("Runtime.enable");
  await call("Log.enable");
  await call("Network.enable");
  await call("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: true,
  });
  await call("Page.enable");
  const until = async (expression, timeoutMs = 60000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const value = await evaluate(expression);
      if (value) return value;
      await wait(150);
    }
    try {
      record(
        "page snapshot",
        JSON.stringify(
          await evaluate(
            `({readyState:document.readyState,status:document.querySelector('.engine-status')?.textContent,loadError:document.querySelector('.workspace-load-error')?.textContent,resources:performance.getEntriesByType('resource').filter(r=>r.name.includes('/_next/')||r.name.includes('/duckdb/')).slice(-15).map(r=>({path:new URL(r.name).pathname,duration:Math.round(r.duration)}))})`,
          ),
        ),
      );
    } catch {
      /* The page may have navigated away. */
    }
    throw Error(`Timed out waiting for ${expression}`);
  };
  await call("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  async function openCase(caseId) {
    await call("Page.navigate", {
      url: `${base}/cases/${caseId}/investigation`,
    });
    await until(
      "document.querySelector('.workspace-editor-actions button:last-child') !== null",
    );
    await until(
      "document.querySelector('.workspace-toolbar .engine-status')?.textContent.includes('Ready') || document.querySelector('.workspace-load-error') !== null",
    );
    const error = await evaluate(
      "document.querySelector('.workspace-load-error')?.textContent",
    );
    assert.equal(error, undefined, error);
    await until("document.querySelectorAll('.schema-table').length === 7");
  }
  async function setEditor(sql) {
    await evaluate("document.querySelector('.cm-content').focus()");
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
    await wait(100);
    assert.equal(
      (
        await evaluate("document.querySelector('.cm-content').textContent")
      ).trim(),
      sql,
    );
  }
  async function runSql(sql, shortcut = false) {
    await setEditor(sql);
    if (shortcut) {
      await call("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Enter",
        code: "Enter",
        modifiers: 2,
        windowsVirtualKeyCode: 13,
      });
      await call("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Enter",
        code: "Enter",
        modifiers: 2,
        windowsVirtualKeyCode: 13,
      });
    } else
      await evaluate(
        "document.querySelector('.workspace-editor-actions button:last-child').click()",
      );
    await until(
      "document.querySelector('.workspace-results tbody tr') !== null || document.querySelector('.results-empty') !== null || document.querySelector('.results-error') !== null",
    );
    return JSON.parse(
      await evaluate(
        "JSON.stringify({rows:[...document.querySelectorAll('.workspace-results tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent)),error:document.querySelector('.results-error')?.textContent||null,empty:!!document.querySelector('.results-empty')})",
      ),
    );
  }
  await openCase("silent-platform");
  console.log("PASS editor, engine initialization, schema explorer");
  // Exercise CodeMirror's history with a document larger than its viewport.
  await setEditor("SELECT 1");
  async function editorShortcut(key, code, modifiers, windowsVirtualKeyCode) {
    await call("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
      windowsVirtualKeyCode,
    });
    await call("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
      windowsVirtualKeyCode,
    });
  }
  await call("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "x",
    code: "KeyX",
    text: "x",
    windowsVirtualKeyCode: 88,
  });
  await call("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "x",
    code: "KeyX",
    windowsVirtualKeyCode: 88,
  });
  await until(
    "document.querySelector('.cm-content')?.textContent.includes('SELECT 1x')",
  );
  await editorShortcut("z", "KeyZ", 2, 90);
  await until(
    "!document.querySelector('.cm-content')?.textContent.includes('SELECT 1x')",
    5000,
  );
  await editorShortcut("y", "KeyY", 2, 89);
  await until(
    "document.querySelector('.cm-content')?.textContent.includes('SELECT 1x')",
    5000,
  );
  await call("Input.insertText", {
    text: "\n-- large draft".repeat(3000) + "\nSELECT 123 AS marker",
  });
  await until(
    "document.querySelector('.cm-content')?.textContent.includes('marker')",
  );
  await setEditor("SELECT * FROM s");
  await editorShortcut(" ", "Space", 2, 32);
  await until(
    "document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('suspects')",
  );
  await editorShortcut("Escape", "Escape", 0, 27);
  console.log("PASS large editor draft, undo/redo and schema autocomplete");
  await setEditor("SELECT 42 AS preserved_draft");
  await evaluate(
    "window.__originalSetTimeout = window.setTimeout; window.setTimeout = function(fn, ms, ...args) { return window.__originalSetTimeout(fn, ms === 30000 ? 0 : ms, ...args); }",
  );
  await evaluate(
    "document.querySelector('.workspace-editor-actions button:last-child').click()",
  );
  await until("document.querySelector('.workspace-load-error') !== null");
  await evaluate(
    "window.setTimeout = window.__originalSetTimeout; document.querySelector('.workspace-load-error button').click()",
  );
  await until(
    "document.querySelector('.workspace-toolbar .engine-status')?.textContent.includes('Ready')",
  );
  assert.equal(
    (
      await evaluate("document.querySelector('.cm-content').textContent")
    ).trim(),
    "SELECT 42 AS preserved_draft",
  );
  console.log("PASS draft preserved after worker timeout and recovery");
  const clickCheck = async () => {
    const previous = await evaluate(
      "document.querySelector('.objective-feedback')?.textContent || ''",
    );
    await evaluate(
      "document.querySelector('.objective-check-actions button').click()",
    );
    return until(
      `document.querySelector('.objective-feedback')?.textContent !== ${JSON.stringify(previous)} && document.querySelector('.objective-feedback')?.textContent`,
    );
  };
  const revealAllHints = async (expectedSessionTotal) => {
    assert.equal(
      await evaluate("document.querySelectorAll('.hint-level').length"),
      3,
    );
    for (let level = 1; level <= 3; level++) {
      assert.equal(
        await evaluate(
          "document.querySelectorAll('.hint-reveal-button').length",
        ),
        1,
      );
      await evaluate("document.querySelector('.hint-reveal-button').click()");
      await until(
        `document.querySelectorAll('.hint-revealed-content').length === ${level}`,
      );
    }
    assert.match(
      await evaluate("document.querySelector('.hint-complete').textContent"),
      /All hints/,
    );
    assert.match(
      await evaluate(
        "document.querySelector('.hint-toggle small').textContent",
      ),
      new RegExp(`${expectedSessionTotal} this session`),
    );
  };
  assert.equal(
    await evaluate("document.querySelectorAll('.objective-choice').length"),
    3,
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.objective-choice:disabled').length",
    ),
    2,
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.hint-revealed-content').length",
    ),
    0,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('.hint-reveal-button').length"),
    1,
  );
  await revealAllHints(3);
  await evaluate("document.querySelector('.hint-toggle').click()");
  assert.equal(
    await evaluate(
      "document.querySelector('.hint-toggle').getAttribute('aria-expanded')",
    ),
    "false",
  );
  await evaluate("document.querySelector('.hint-toggle').click()");
  await until(
    "document.querySelectorAll('.hint-revealed-content').length === 3",
  );
  await runSql(
    "SELECT s.name, COUNT(*) AS visits FROM access_logs a JOIN suspects s ON a.person_id=s.id WHERE a.location_id=2 GROUP BY s.name HAVING COUNT(*)=2",
  );
  assert.match(await clickCheck(), /Discovery confirmed/);
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.objective-choice:disabled').length",
    ),
    1,
  );
  await evaluate("document.querySelectorAll('.objective-choice')[0].click()");
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.hint-revealed-content').length",
    ),
    3,
  );
  await evaluate("document.querySelectorAll('.objective-choice')[1].click()");
  await until(
    "document.querySelectorAll('.hint-revealed-content').length === 0",
  );
  const failedObjectiveQuery = await runSql(
    "SELECT missing_column FROM evidence",
  );
  assert.match(failedObjectiveQuery.error, /missing_column/i);
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.objective-choice small').item(0).textContent",
    ),
    "Complete",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.objective-check-actions button').disabled",
    ),
    true,
  );
  await runSql(
    "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id=s.id WHERE e.id=1",
  );
  assert.match(await clickCheck(), /Incomplete evidence/);
  assert.equal(
    await evaluate(
      "document.querySelectorAll('.objective-choice small').item(1).textContent",
    ),
    "Available",
  );
  await revealAllHints(6);
  await runSql(
    "SELECT s.name, e.label FROM evidence e JOIN suspects s ON e.suspect_id=s.id WHERE e.location_id=2 ORDER BY e.id DESC",
  );
  assert.match(await clickCheck(), /Discovery confirmed/);
  await revealAllHints(9);
  await runSql(
    "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id=s.id WHERE e.kind='Digital'",
  );
  assert.match(await clickCheck(), /Case complete/);
  assert.match(
    await evaluate(
      "document.querySelector('.workspace-case-meta').textContent",
    ),
    /Case complete/,
  );
  await evaluate("document.querySelectorAll('.objective-choice')[0].click()");
  assert.match(await clickCheck(), /Already recorded/);
  assert.match(
    await evaluate(
      "document.querySelector('.completion-score strong').textContent",
    ),
    /910/,
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.completion-stats div:nth-child(4) strong').textContent",
    ),
    "+600",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.completion-stats div:nth-child(2) strong').textContent",
    ),
    "9",
  );
  await evaluate(
    "document.querySelector('.case-completion-panel').scrollIntoView()",
  );
  await wait(250);
  const completionShot = await call("Page.captureScreenshot", {
    format: "png",
  });
  writeFileSync(
    join(tmpdir(), "sql-completion.png"),
    Buffer.from(completionShot.data, "base64"),
  );
  await evaluate("document.querySelector('.completion-foot a').click()");
  await until("document.querySelector('.dashboard-session-summary') !== null");
  assert.match(
    await evaluate(
      "document.querySelector('.dashboard-session-summary').textContent",
    ),
    /600 XP/,
  );
  assert.match(
    await evaluate("document.querySelector('.sample-label').textContent"),
    /preview data/i,
  );
  await evaluate(
    "document.querySelector('.session-achievements summary').click()",
  );
  assert.ok(
    await evaluate(
      "document.querySelectorAll('.session-achievements li.is-unlocked').length >= 2",
    ),
  );
  assert.match(
    await evaluate(
      "document.querySelector('.session-achievements').textContent",
    ),
    /First Discovery/,
  );
  console.log(
    "PASS completion score, XP, duplicate prevention, and live session dashboard",
  );
  await openCase("silent-platform");
  console.log(
    "PASS silent-platform result validation, progression, evidence, repeat, completion",
  );
  console.log(
    "PASS silent-platform all hint levels, collapse, and objective history",
  );
  const queries = [
    ["SELECT", "SELECT name FROM suspects LIMIT 1", "Iris Chen"],
    [
      "WHERE",
      "SELECT name FROM suspects WHERE role = 'Dispatcher'",
      "Iris Chen",
    ],
    [
      "ORDER BY and LIMIT",
      "SELECT name FROM suspects ORDER BY name DESC LIMIT 1",
      "Owen Marsh",
    ],
    [
      "GROUP BY and HAVING",
      "SELECT location_id, COUNT(*) AS visits FROM access_logs GROUP BY location_id HAVING COUNT(*) > 1",
      "2",
    ],
    [
      "INNER JOIN",
      "SELECT s.name FROM suspects s INNER JOIN evidence e ON e.suspect_id=s.id WHERE e.id=1",
      "Iris Chen",
    ],
    [
      "LEFT JOIN",
      "SELECT s.name FROM suspects s LEFT JOIN evidence e ON e.suspect_id=s.id ORDER BY s.id LIMIT 1",
      "Iris Chen",
    ],
    ["aggregate", "SELECT COUNT(*) FROM witnesses", "3"],
    [
      "subquery",
      "SELECT name FROM suspects WHERE id IN (SELECT suspect_id FROM evidence WHERE id=4)",
      "Caleb Moss",
    ],
  ];
  for (const [label, sql, expected] of queries) {
    const result = await runSql(sql, label === "SELECT");
    assert.equal(result.error, null, label);
    assert.equal(result.rows[0]?.[0], expected, label);
    console.log(`PASS ${label}`);
  }
  const empty = await runSql("SELECT name FROM suspects WHERE id=999");
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.empty, true);
  console.log("PASS empty result");
  const invalid = await runSql("SELECT missing_column FROM suspects");
  assert.match(invalid.error, /missing_column/i);
  console.log("PASS invalid SQL");
  const write = await runSql("DROP TABLE suspects");
  assert.match(write.error, /read-only/i);
  console.log("PASS read-only guard");
  assert.ok(
    (await evaluate(
      "document.querySelectorAll('.workspace-history li').length",
    )) >= 5,
  );
  await evaluate(
    "document.querySelector('.workspace-history li:last-child button').click()",
  );
  assert.ok(
    (
      await evaluate("document.querySelector('.cm-content').textContent")
    ).includes("SELECT"),
  );
  await evaluate("document.querySelector('.history-clear').click()");
  assert.equal(
    await evaluate("document.querySelectorAll('.workspace-history li').length"),
    0,
  );
  console.log("PASS history selection and clearing");
  await evaluate(
    "document.querySelector('.workspace-sidebar-top button').click()",
  );
  assert.equal(
    await evaluate("document.querySelector('.workspace-sidebar') === null"),
    true,
  );
  await evaluate(
    "document.querySelector('.workspace-toolbar .icon-button').click()",
  );
  assert.equal(
    await evaluate("document.querySelector('.workspace-sidebar') !== null"),
    true,
  );
  console.log("PASS sidebar collapse and expand");
  await evaluate("document.querySelector('.workspace-resizer').focus()");
  await call("Runtime.evaluate", {
    expression:
      "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    awaitPromise: true,
  });
  assert.equal(
    await evaluate(
      "document.activeElement === document.querySelector('.workspace-resizer')",
    ),
    true,
  );
  await call("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "ArrowRight",
    code: "ArrowRight",
    windowsVirtualKeyCode: 39,
  });
  await call("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "ArrowRight",
    code: "ArrowRight",
    windowsVirtualKeyCode: 39,
  });
  await until(
    "document.querySelector('.workspace-resizer').getAttribute('aria-valuenow') === '301'",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.workspace-resizer').getAttribute('aria-valuenow')",
    ),
    "301",
  );
  console.log("PASS keyboard panel resize");
  await openCase("harbor");
  assert.equal(
    await evaluate("document.querySelectorAll('.objective-choice').length"),
    3,
  );
  await revealAllHints(3);
  await runSql(
    "SELECT s.name FROM access_logs a JOIN locations l ON l.id=a.location_id JOIN suspects s ON s.id=a.person_id WHERE l.name='Pier 14'",
  );
  assert.match(await clickCheck(), /Discovery confirmed/);
  await revealAllHints(6);
  await runSql(
    "SELECT e.label, s.name FROM evidence e JOIN suspects s ON s.id=e.suspect_id WHERE e.kind IN ('Physical','Document')",
  );
  assert.match(await clickCheck(), /Discovery confirmed/);
  await revealAllHints(9);
  await runSql(
    "SELECT e.label, s.name FROM evidence e JOIN suspects s ON s.id=e.suspect_id WHERE e.kind='Digital'",
  );
  assert.match(await clickCheck(), /Case complete/);
  assert.match(
    await evaluate(
      "document.querySelector('.completion-score strong').textContent",
    ),
    /910/,
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.completion-stats div:nth-child(4) strong').textContent",
    ),
    "+620",
  );
  console.log("PASS harbor result validation and case completion");
  console.log("PASS harbor all hint levels and session tracking");
  const harbor = await runSql("SELECT name FROM victims");
  assert.equal(harbor.rows[0]?.[0], "Darren Pike");
  const noLeak = await runSql(
    "SELECT name FROM suspects WHERE name='Iris Chen'",
  );
  assert.equal(noLeak.rows.length, 0);
  console.log("PASS second dataset and case isolation");
  await evaluate(
    "window.__workerTerminations = 0; const previousTerminate = Worker.prototype.terminate; Worker.prototype.terminate = function () { window.__workerTerminations++; return previousTerminate.call(this); }",
  );
  await evaluate(
    "document.querySelector('.workspace-case-header .back-link').click()",
  );
  await until("document.querySelector('.workspace-shell') === null");
  await until("window.__workerTerminations >= 1", 8000);
  console.log("PASS worker cleanup");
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
    await until(
      "document.querySelector('.workspace-toolbar .engine-status')?.textContent.includes('Ready')",
    );
    const dimensions = JSON.parse(
      await evaluate(
        "JSON.stringify({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth})",
      ),
    );
    assert.ok(
      dimensions.scrollWidth <= dimensions.viewport,
      `${label} horizontal overflow`,
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.workspace-objective-check') !== null",
      ),
      true,
    );
    assert.equal(
      await evaluate("document.querySelector('.workspace-hints') !== null"),
      true,
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.objective-check-actions button') !== null",
      ),
      true,
    );
    if (label === "mobile") {
      await until("document.querySelector('.workspace-sidebar') === null");
      await evaluate(
        "document.querySelector('.workspace-toolbar .icon-button').click()",
      );
      assert.equal(
        await evaluate("document.querySelectorAll('.objective-choice').length"),
        3,
      );
    }
    if (label === "mobile" || label === "desktop") {
      const shot = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(
        join(tmpdir(), `sql-workspace-${label}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    console.log(`PASS ${label} layout`);
  }
} catch (error) {
  console.error("SQL browser test failed:", error);
  console.error(
    "Recent browser diagnostics:\n" +
      (diagnostics.join("\n") ||
        "No browser errors or DuckDB responses captured."),
  );
  throw error;
} finally {
  socket?.close();
  browser.kill();
}

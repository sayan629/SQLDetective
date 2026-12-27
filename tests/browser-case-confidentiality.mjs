import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

// This fixture models the projected RPC response. Database behavior is tested
// separately by supabase/tests/player_case_projection.sql.
const original = JSON.parse(
  readFileSync("docs/examples/observatory-case.json", "utf8"),
);
original.objectives[0].expected.rows = [["PRIVATE_SENTINEL"]];
original.objectives[0].hints[0].content = "PRIVATE_SENTINEL";
const document = {
  title: original.title,
  description: original.description,
  briefing: original.briefing,
  victim: original.victim,
  incident: original.incident,
  difficulty: original.difficulty,
  minutes: original.minutes,
  cover: original.cover,
  tables: original.tables,
  objectives: original.objectives.map(
    ({ id, title, description, instructions, requires, hints }) => ({
      id,
      title,
      description,
      instructions,
      requires,
      hints: hints.map(({ level }) => ({ level })),
    }),
  ),
};
const version = "00000000-0000-4000-8000-000000000001";
const mock = createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url?.startsWith("/rest/v1/rpc/published_case_catalog"))
    res.end(
      JSON.stringify([
        {
          version_id: version,
          slug: "observatory-blackout",
          title: document.title,
          description: document.description,
          difficulty: document.difficulty,
          minutes: document.minutes,
          evidence_count: document.tables.length,
        },
      ]),
    );
  else if (req.url?.startsWith("/rest/v1/rpc/managed_case_briefing"))
    res.end(
      JSON.stringify({
        title: document.title,
        description: document.description,
        briefing: document.briefing,
        difficulty: document.difficulty,
        minutes: document.minutes,
        cover: document.cover,
        victim: document.victim,
        incident: document.incident,
        objectives: document.objectives.map((o) => o.title),
        evidence: document.tables.map((t) => ({
          name: t.name,
          description: "Investigation records",
          records: t.rows.length,
        })),
      }),
    );
  else if (req.url?.startsWith("/rest/v1/rpc/managed_case_version"))
    res.end(JSON.stringify(document));
  else {
    res.statusCode = 404;
    res.end("{}");
  }
});
await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
const mockPort = mock.address().port;
const reserve = createServer();
await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
const port = reserve.address().port;
await new Promise((resolve) => reserve.close(resolve));
const profile = mkdtempSync(join(tmpdir(), "sql-confidentiality-"));
// An isolated project avoids interfering with an existing next dev server.
const project = mkdtempSync(join(resolve("."), ".confidentiality-test-"));
for (const name of [
  "src",
  "next.config.ts",
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.json",
  "postcss.config.mjs",
])
  cpSync(resolve(name), join(project, name), { recursive: true });
mkdirSync(join(project, "docs", "examples"), { recursive: true });
cpSync(
  resolve("docs/examples/observatory-case.json"),
  join(project, "docs/examples/observatory-case.json"),
);
symlinkSync(resolve("node_modules"), join(project, "node_modules"), "junction");
symlinkSync(resolve("public"), join(project, "public"), "junction");
writeFileSync(
  join(project, "next.config.ts"),
  "export default " +
    JSON.stringify({ turbopack: { root: resolve(".") }, agentRules: false }) +
    ";",
);
const server = spawn(
  process.execPath,
  [
    resolve("node_modules/next/dist/bin/next"),
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    cwd: project,
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-fixture-key",
      SQL_DETECTIVE_HINT_SECRET: randomBytes(32).toString("hex"),
    },
  },
);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let browser;
let socket;
function stop(child) {
  if (!child?.pid) return;
  if (process.platform === "win32")
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
  else child.kill();
}
try {
  const base = `http://127.0.0.1:${port}`;
  const path = `/cases/managed-${version}/investigation`;
  let html;
  for (let i = 0; i < 120; i++) {
    try {
      const response = await fetch(base + path, {
        signal: AbortSignal.timeout(60000),
      });
      if (response.ok) {
        html = await response.text();
        break;
      }
    } catch {
      /* Wait for the local server. */
    }
    await wait(500);
  }
  assert.ok(
    html?.includes("The Observatory Blackout"),
    "fixture route did not load",
  );
  assert.ok(!html.includes("PRIVATE_SENTINEL"));
  for (const route of ["/cases", `/cases/managed-${version}`]) {
    for (const headers of [{}, { RSC: "1" }]) {
      const response = await fetch(base + route, { headers });
      assert.ok(response.ok, `Failed to load ${route}`);
      const body = await response.text();
      assert.ok(body.includes("The Observatory Blackout"));
      assert.ok(!body.includes("PRIVATE_SENTINEL"));
    }
  }
  const flight = await fetch(base + path, { headers: { RSC: "1" } });
  assert.ok(flight.ok);
  const payload = await flight.text();
  assert.ok(!payload.includes("PRIVATE_SENTINEL"));

  const debugPort = 19000 + Math.floor(Math.random() * 1000);
  browser = spawn(
    process.env.CHROME_PATH ??
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless",
      "--disable-gpu",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let pages;
  for (let i = 0; i < 80; i++) {
    try {
      pages = await (
        await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      ).json();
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
  const responses = new Map();
  let inspected = 0;
  let leaked = false;
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const next = ++id;
      pending.set(next, resolve);
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      pending.get(message.id)?.(message.result);
      pending.delete(message.id);
    }
    if (
      message.method === "Network.responseReceived" &&
      message.params.response.url.startsWith(base)
    )
      responses.set(message.params.requestId, message.params.type);
    if (
      message.method === "Network.loadingFinished" &&
      responses.get(message.params.requestId) === "Document"
    ) {
      void call("Network.getResponseBody", {
        requestId: message.params.requestId,
      }).then((body) => {
        if (body?.body) {
          inspected++;
          if (body.body.includes("PRIVATE_SENTINEL")) leaked = true;
        }
      });
    }
  };
  await call("Network.enable");
  await call("Page.navigate", { url: base + path });
  for (let i = 0; i < 120 && !inspected; i++) await wait(250);
  assert.ok(inspected > 0, "browser document response was not inspected");
  assert.equal(leaked, false);
  const evaluate = async (expression) =>
    (await call("Runtime.evaluate", { expression, returnByValue: true })).result
      ?.value;
  const until = async (expression) => {
    for (let i = 0; i < 240; i++) {
      if (await evaluate(expression)) return;
      await wait(250);
    }
    throw new Error("Browser timed out: " + expression);
  };
  await until(
    "document.querySelector('.workspace-toolbar .engine-status')?.textContent.includes('Ready')",
  );
  await until(
    "document.body.textContent.includes('Sign in to validate this case')",
  );
  const query = async (sql, expectedText) => {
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
    await evaluate(
      "document.querySelector('.workspace-editor-actions button:last-child').click()",
    );
    await until(
      `document.querySelector('.workspace-results tbody')?.textContent.includes(${JSON.stringify(expectedText)})`,
    );
    return evaluate(
      "document.querySelector('.workspace-results tbody').textContent",
    );
  };
  assert.match(
    await query(
      "SELECT s.name FROM access_logs a JOIN suspects s ON s.id=a.suspect_id WHERE a.room='Control room'",
      "Nina Orr",
    ),
    /Nina Orr/,
  );
  assert.match(
    await query(
      "SELECT e.label, s.name FROM evidence e JOIN suspects s ON s.id=e.suspect_id WHERE e.label='Maintenance note'",
      "Maintenance note",
    ),
    /Maintenance note.*Nina Orr/,
  );
  console.log(
    "PASS local fixture HTML, RSC, browser response and Observatory DuckDB queries",
  );
} finally {
  socket?.close();
  stop(browser);
  stop(server);
  mock.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}

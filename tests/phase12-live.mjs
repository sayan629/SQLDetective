import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || !service) throw Error("Missing test configuration");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, service, options);
const client = createClient(url, key, options);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const email =
  "sql-detective-check-" + randomBytes(10).toString("hex") + "@example.com";
const password = "Aa9!" + randomBytes(20).toString("hex");
const base = process.env.SQL_TEST_URL ?? "http://localhost:3000";
let userId, browser, socket, profile;
try {
  const { data: created, error: ce } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: "Phase 12 Verification" },
  });
  if (ce) throw Error("Create test account: " + ce.code);
  userId = created.user.id;
  const { error: le } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (le) throw Error("Test login: " + le.code);
  const { data: isAdmin, error: ae } = await client.rpc("is_case_admin");
  assert.equal(ae, null);
  assert.equal(isAdmin, false);
  const denied = await client.rpc("manage_case", {
    p_action: "create",
    p_id: null,
    p_slug: "unauthorized-check",
    p_document: {},
  });
  assert.ok(denied.error, "Unauthorized mutation must be denied");
  assert.equal(denied.error.code, "42501", "Expected permission denial");
  console.log("PASS normal user denied direct admin mutation");
  const counts = await client.rpc("admin_dashboard_counts");
  assert.ok(counts.error, "Unauthorized admin counts must be denied");
  assert.equal(counts.error.code, "42501", "Expected permission denial");
  console.log("PASS normal user denied admin dashboard data");
  const { data: cases, error: pe } = await client.rpc("published_cases");
  if (pe) throw Error("Published listing: " + pe.code);
  const file = cases.find((c) => c.slug === "the-observatory-blackout");
  assert.ok(file, "Published case missing");
  assert.equal(file.document.objectives.length, 2);
  // Use a separate Chrome profile and TCP debugger for this test.
  const port = 10000 + Math.floor(Math.random() * 20000);
  profile = mkdtempSync(join(tmpdir(), "sql-detective-phase12-"));
  browser = spawn(
    process.env.CHROME_PATH ??
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=" + port,
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let pages;
  for (let i = 0; i < 100; i++) {
    try {
      pages = await (
        await fetch("http://127.0.0.1:" + port + "/json/list")
      ).json();
      break;
    } catch {
      await sleep(200);
    }
  }
  assert.ok(pages, "Chrome unavailable");
  socket = new WebSocket(
    pages.find((p) => p.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((r, j) => {
    socket.onopen = r;
    socket.onerror = j;
  });
  let seq = 0;
  const pending = new Map();
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  };
  const call = (method, params = {}) =>
    new Promise((r, j) => {
      const id = ++seq;
      pending.set(id, (m) =>
        m.error ? j(Error(m.error.message)) : r(m.result),
      );
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) =>
    (
      await call("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    ).result?.value;
  const until = async (expression) => {
    for (let i = 0; i < 200; i++) {
      try {
        const v = await evaluate("Boolean(" + expression + ")");
        if (v) return v;
      } catch {}
      await sleep(150);
    }
    throw Error("Timed out: " + expression);
  };
  const navigate = async (path) => {
    await call("Page.navigate", { url: base + path });
  };
  const fill = async (selector, value) => {
    await until("document.querySelector(" + JSON.stringify(selector) + ")");
    await evaluate(
      "document.querySelector(" + JSON.stringify(selector) + ").focus()",
    );
    await call("Input.insertText", { text: value });
  };
  await navigate("/sign-in");
  await until("document.querySelector('#email')");
  await sleep(700);
  await fill("#email", email);
  await fill("#password", password);
  await evaluate("document.querySelector('button[type=submit]').click()");
  await until(
    "location.pathname === '/account' && document.querySelector('.account-stats')",
  );
  await navigate("/admin");
  await until("document.body.textContent.includes('Page not found')");
  console.log("PASS signed-in normal user denied /admin");
  await navigate("/cases/managed-" + file.version_id + "/investigation");
  await until(
    "document.querySelector('.workspace-toolbar .engine-status')?.textContent.includes('Ready')",
  );
  console.log("PASS published case loaded in browser DuckDB");
  async function run(sql, expectedText) {
    await until("document.querySelector('.cm-content')");
    let entered = false;
    for (let attempt = 0; attempt < 5 && !entered; attempt++) {
      await evaluate(
        "document.querySelector('.workspace-editor-actions button:first-child').click()",
      );
      await sleep(200);
      await call("Input.insertText", { text: sql });
      await sleep(300);
      entered = await evaluate(
        "document.querySelector('.cm-content')?.textContent.includes(" +
          JSON.stringify(sql) +
          ")",
      );
    }
    assert.ok(entered, "SQL editor did not retain the query");
    await evaluate(
      "document.querySelector('.workspace-editor-actions button:last-child').click()",
    );
    await until(
      "document.querySelector('.workspace-results tbody')?.textContent.includes(" +
        JSON.stringify(expectedText) +
        ")",
    );
    await evaluate(
      "document.querySelector('.objective-check-actions button').click()",
    );
    await until(
      "document.querySelector('.objective-feedback')?.textContent.includes('Discovery confirmed') || document.querySelector('.case-completion-panel')",
    );
  }
  await run(
    "SELECT s.name FROM suspects s JOIN access_logs a ON a.suspect_id=s.id WHERE a.room='Control room'",
    "Nina Orr",
  );
  console.log("PASS objective 1 confirmed");
  await run(
    "SELECT e.label, s.name FROM evidence e JOIN suspects s ON s.id=e.suspect_id WHERE e.label='Maintenance note'",
    "Maintenance note",
  );
  console.log("PASS objective 2 confirmed");
  const { data: progress, error: re } = await client
    .from("case_progress")
    .select("status,score,xp_earned")
    .eq("case_id", "managed-" + file.version_id)
    .single();
  if (re) throw Error("Read progress: " + re.code);
  assert.equal(progress.status, "completed");
  assert.ok(progress.xp_earned > 0);
  console.log("PASS persisted completed case and XP");
} catch (e) {
  console.error("FAIL", e.message);
  process.exitCode = 1;
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) {
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill();
    await Promise.race([exited, sleep(5000)]);
  }
  if (profile) {
    try {
      rmSync(profile, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
    } catch {
      console.error("Temporary Chrome profile cleanup failed");
      process.exitCode = 1;
    }
  }
  if (userId) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      console.error("Cleanup failed", error.code);
      process.exitCode = 1;
    } else console.log("PASS temporary user removed");
  }
}

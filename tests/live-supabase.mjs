// Run only against a Supabase project with the Phase 10 migration applied.
// Reads .env and ignored .env.test.local; never logs credentials or tokens.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

function readEnv(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line))
      .map((line) => {
        const divider = line.indexOf("=");
        return [
          line.slice(0, divider).trim(),
          line
            .slice(divider + 1)
            .trim()
            .replace(/^['"]|['"]$/g, ""),
        ];
      }),
  );
}

const config = {
  ...readEnv(".env"),
  ...readEnv(".env.local"),
  ...readEnv(".env.test.local"),
};
const url = config.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = config.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const adminKey = config.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !adminKey) {
  console.error(
    "Missing Supabase URL, anon key, or server-only SUPABASE_SERVICE_ROLE_KEY in .env.test.local.",
  );
  process.exit(2);
}

const options = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url, adminKey, options);
const publicClient = () => createClient(url, anonKey, options);
const testUsers = [];
const random = () => randomBytes(12).toString("hex");
const check = (error, label) => {
  if (error) throw new Error(`${label}: ${error.code ?? error.message}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function makeUser(label) {
  const email = `sql-detective-live-${random()}@example.com`;
  const password = `Aa9!${random()}${random()}`;
  let registeredThroughSignup = false;
  const { data: signup, error: signupError } =
    process.env.SQL_TEST_SKIP_SIGNUP === "1"
      ? { data: null, error: { code: "skipped_rate_limit" } }
      : await publicClient().auth.signUp({
          email,
          password,
          options: {
            data: { full_name: `Live Test ${label}` },
            emailRedirectTo:
              "http://localhost:3000/auth/callback?next=/account",
          },
        });
  let id = signup?.user?.id;
  if (!signupError && id) {
    registeredThroughSignup = true;
    testUsers.push({ id, email });
    const { error } = await admin.auth.admin.updateUserById(id, {
      email_confirm: true,
    });
    check(error, `confirm test user ${label}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: `Live Test ${label}` },
    });
    check(error, `create test user ${label}`);
    id = data.user?.id;
    assert.ok(id);
    testUsers.push({ id, email });
  }
  const client = publicClient();
  const { data: signedIn, error: loginError } =
    await client.auth.signInWithPassword({ email, password });
  check(loginError, `login test user ${label}`);
  assert.equal(signedIn.user?.id, id);
  return {
    id,
    email,
    password,
    client,
    registeredThroughSignup,
    signupErrorCode: signupError?.code ?? null,
  };
}

async function expectOwnRows(client, ownId, otherId, expectedCase) {
  for (const [table, field] of [
    ["profiles", "id"],
    ["user_progress", "user_id"],
  ]) {
    const { data, error } = await client.from(table).select(field);
    check(error, `${table} read`);
    assert.equal(data.length, 1);
    assert.equal(data[0][field], ownId);
    assert.notEqual(data[0][field], otherId);
  }
  const { data: cases, error } = await client
    .from("case_progress")
    .select("user_id,case_id");
  check(error, "case progress read");
  assert.ok(cases.length >= 1);
  assert.ok(cases.every((item) => item.user_id === ownId));
  assert.ok(cases.some((item) => item.case_id === expectedCase));
  assert.ok(cases.every((item) => item.user_id !== otherId));
}

async function readXp(client) {
  const { data, error } = await client
    .from("user_progress")
    .select("xp,cases_completed")
    .single();
  check(error, "read XP");
  return data;
}

async function browserFlow(accountA, accountB, expectedXpA, expectedXpB) {
  const chromePath =
    process.env.CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const base = process.env.SQL_TEST_URL ?? "http://localhost:3000";
  const port = 9550 + Math.floor(Math.random() * 300);
  const browser = spawn(
    chromePath,
    [
      "--headless",
      "--disable-gpu",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${mkdtempSync(join(tmpdir(), "sql-detective-live-"))}`,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let socket;
  try {
    let pages;
    for (let attempt = 0; attempt < 80; attempt++) {
      try {
        pages = await (
          await fetch(`http://127.0.0.1:${port}/json/list`)
        ).json();
        break;
      } catch {
        await sleep(250);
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
        resolve(message);
      }
    };
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, (message) =>
          message.error
            ? reject(new Error(message.error.message))
            : resolve(message.result),
        );
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    const evaluate = async (expression) =>
      (await call("Runtime.evaluate", { expression, returnByValue: true }))
        .result?.value;
    const until = async (expression, timeoutMs = 30000) => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        try {
          if (await evaluate(expression)) return;
        } catch {
          /* Navigation may replace the execution context. */
        }
        await sleep(150);
      }
      throw new Error(`Browser condition timed out: ${expression}`);
    };
    const navigate = async (path) => {
      await call("Page.navigate", { url: `${base}${path}` });
      await until("document.readyState !== 'loading'");
    };
    const fill = async (selector, value) => {
      await evaluate(
        `document.querySelector(${JSON.stringify(selector)}).focus()`,
      );
      await call("Input.insertText", { text: value });
    };
    async function login(account, expectedXp) {
      await navigate("/sign-in");
      await until("document.querySelector('#email') !== null");
      await sleep(800);
      await fill("#email", account.email);
      await fill("#password", account.password);
      await evaluate("document.querySelector('button[type=submit]').click()");
      try {
        await until(
          "location.pathname === '/account' && document.querySelector('.account-stats') !== null",
        );
      } catch {
        const diagnostic = await evaluate(
          "JSON.stringify({path:location.pathname,error:document.querySelector('.form-error')?.textContent||'',message:document.querySelector('.form-message')?.textContent||'',accountError:document.querySelector('.account-page [role=alert]')?.textContent||'',emailLength:document.querySelector('#email')?.value.length||0,passwordLength:document.querySelector('#password')?.value.length||0})",
        );
        throw new Error(`Browser login failed: ${diagnostic}`);
      }
      assert.equal(
        await evaluate(
          "document.querySelector('.account-stats').textContent.includes(" +
            JSON.stringify(String(expectedXp)) +
            ")",
        ),
        true,
      );
    }
    await login(accountA, expectedXpA);
    await navigate("/cases/silent-platform/investigation");
    await until(
      "document.querySelector('.workspace-case-meta')?.textContent.includes('Progress saved to your account')",
    );
    await until(
      "document.querySelector('.objective-choice')?.textContent.includes('Complete')",
    );
    await call("Page.reload", { ignoreCache: true });
    await until(
      "document.querySelector('.workspace-case-meta')?.textContent.includes('Progress saved to your account')",
    );
    await until(
      "document.querySelector('.objective-choice')?.textContent.includes('Complete')",
    );
    console.log("PASS browser objective and XP restoration after full reload");
    await until("document.querySelector('.nav-signout') !== null");
    await evaluate("document.querySelector('.nav-signout').click()");
    await until("location.pathname === '/'");
    await navigate("/account");
    await until("location.pathname === '/sign-in'");
    console.log("PASS browser logout and protected route");
    await login(accountB, expectedXpB);
    assert.equal(
      await evaluate("document.querySelector('h1')?.textContent"),
      "Live Test B",
    );
    console.log("PASS second browser account login and separate XP");
  } finally {
    socket?.close();
    browser.kill();
  }
}

try {
  const a = await makeUser("A");
  const b = await makeUser("B");
  console.log(
    `REGISTRATION_UI_BACKEND=${a.registeredThroughSignup && b.registeredThroughSignup ? "both public signups succeeded" : "at least one signup required admin fallback"}`,
  );
  if (!a.registeredThroughSignup || !b.registeredThroughSignup)
    console.log(
      `SIGNUP_ERROR_CODES=${[a.signupErrorCode ?? "none", b.signupErrorCode ?? "none"].join(",")}`,
    );
  console.log("PASS two confirmed accounts and email/password login");
  const fingerprint = (value) =>
    createHash("sha256").update(value).digest("hex");
  check(
    (
      await a.client.rpc("record_query_attempt", {
        p_case_id: "silent-platform",
        p_fingerprint: fingerprint(random()),
        p_success: true,
        p_join: false,
      })
    ).error,
    "A query attempt",
  );
  check(
    (
      await b.client.rpc("record_query_attempt", {
        p_case_id: "harbor",
        p_fingerprint: fingerprint(random()),
        p_success: true,
        p_join: false,
      })
    ).error,
    "B query attempt",
  );
  await expectOwnRows(a.client, a.id, b.id, "silent-platform");
  await expectOwnRows(b.client, b.id, a.id, "harbor");
  const directWrite = await a.client
    .from("user_progress")
    .update({ xp: 999999 })
    .eq("user_id", a.id);
  assert.ok(
    directWrite.error,
    "Direct client XP update unexpectedly succeeded",
  );
  console.log("PASS real account RLS isolation and direct XP write denial");
  check(
    (
      await a.client.rpc("reveal_objective_hint", {
        p_case_id: "silent-platform",
        p_objective_id: "silent-office-access",
        p_hint_id: "silent-office-access-hint-1",
      })
    ).error,
    "reveal hint",
  );
  const result = await a.client.rpc("submit_objective_result", {
    p_case_id: "silent-platform",
    p_objective_id: "silent-office-access",
    p_columns: [
      { name: "name", type: "Utf8" },
      { name: "visits", type: "Int64" },
    ],
    p_rows: [["Iris Chen", 2]],
    p_truncated: false,
  });
  check(result.error, "first objective submission");
  assert.equal(result.data.outcome, "correct");
  const firstXp = (await readXp(a.client)).xp;
  assert.ok(firstXp > 0);
  const duplicate = await a.client.rpc("submit_objective_result", {
    p_case_id: "silent-platform",
    p_objective_id: "silent-office-access",
    p_columns: [
      { name: "name", type: "Utf8" },
      { name: "visits", type: "Int64" },
    ],
    p_rows: [["Iris Chen", 2]],
    p_truncated: false,
  });
  check(duplicate.error, "duplicate objective submission");
  assert.equal(duplicate.data.outcome, "already-completed");
  assert.equal((await readXp(a.client)).xp, firstXp);
  console.log(
    "PASS objective, hint, XP persistence and duplicate reward prevention",
  );
  const second = await a.client.rpc("submit_objective_result", {
    p_case_id: "silent-platform",
    p_objective_id: "silent-office-evidence",
    p_columns: [
      { name: "label", type: "Utf8" },
      { name: "name", type: "Utf8" },
    ],
    p_rows: [
      ["Unmarked tea cup", "Iris Chen"],
      ["Altered shift sheet", "Owen Marsh"],
    ],
    p_truncated: false,
  });
  check(second.error, "second objective submission");
  assert.equal(second.data.outcome, "correct");
  const third = await a.client.rpc("submit_objective_result", {
    p_case_id: "silent-platform",
    p_objective_id: "silent-signal-trail",
    p_columns: [
      { name: "label", type: "Utf8" },
      { name: "name", type: "Utf8" },
    ],
    p_rows: [["Signal override", "Caleb Moss"]],
    p_truncated: false,
  });
  check(third.error, "final objective submission");
  assert.equal(third.data.outcome, "case-solved");
  const completedProgress = await readXp(a.client);
  assert.equal(completedProgress.cases_completed, 1);
  const { data: completedCase, error: completedCaseError } = await a.client
    .from("case_progress")
    .select("status,score,xp_earned")
    .eq("case_id", "silent-platform")
    .single();
  check(completedCaseError, "completed case read");
  assert.equal(completedCase.status, "completed");
  assert.ok(completedCase.score <= 1000);
  const repeatFinal = await a.client.rpc("submit_objective_result", {
    p_case_id: "silent-platform",
    p_objective_id: "silent-signal-trail",
    p_columns: [
      { name: "label", type: "Utf8" },
      { name: "name", type: "Utf8" },
    ],
    p_rows: [["Signal override", "Caleb Moss"]],
    p_truncated: false,
  });
  check(repeatFinal.error, "repeat final objective");
  assert.equal(repeatFinal.data.outcome, "already-completed");
  assert.equal((await readXp(a.client)).xp, completedProgress.xp);
  console.log(
    "PASS case completion, score cap, and repeated case reward prevention",
  );
  const bResult = await b.client.rpc("submit_objective_result", {
    p_case_id: "harbor",
    p_objective_id: "harbor-pier-access",
    p_columns: [{ name: "name", type: "Utf8" }],
    p_rows: [["Mara Flint"]],
    p_truncated: false,
  });
  check(bResult.error, "B objective submission");
  assert.equal(bResult.data.outcome, "correct");
  const bXp = (await readXp(b.client)).xp;
  assert.ok(bXp > 0);
  const { data: aObjectives, error: aReadError } = await a.client
    .from("objective_progress")
    .select("user_id,case_id,objective_id");
  check(aReadError, "A objective read");
  assert.ok(aObjectives.every((row) => row.user_id === a.id));
  const { data: bObjectives, error: bReadError } = await b.client
    .from("objective_progress")
    .select("user_id,case_id,objective_id");
  check(bReadError, "B objective read");
  assert.ok(bObjectives.every((row) => row.user_id === b.id));
  console.log("PASS cross-account objective isolation");
  await browserFlow(a, b, completedProgress.xp, bXp);
  check((await a.client.auth.signOut()).error, "A API logout");
  const { data: afterLogout } = await a.client.auth.getSession();
  assert.equal(afterLogout.session, null);
  const fresh = publicClient();
  check(
    (
      await fresh.auth.signInWithPassword({
        email: a.email,
        password: a.password,
      })
    ).error,
    "A API re-login",
  );
  assert.equal((await readXp(fresh)).xp, completedProgress.xp);
  console.log("PASS API logout, re-login, and saved XP restoration");
} finally {
  for (const user of testUsers) {
    if (!user.email.startsWith("sql-detective-live-")) continue;
    const { error } = await admin.auth.admin.deleteUser(user.id);
    console.log(
      error
        ? `CLEANUP_FAILED=${error.code ?? error.message}`
        : "CLEANUP_TEST_USER=ok",
    );
  }
}

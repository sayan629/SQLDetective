// Disposable local Supabase only. Requires Docker Desktop on Windows.
// No SQL is run unless this script is explicitly invoked.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const raw = process.env.LOCAL_SUPABASE_TEST_DATABASE_URL;
if (!raw) throw new Error("Set LOCAL_SUPABASE_TEST_DATABASE_URL.");
let url;
try { url = new URL(raw); } catch { throw new Error("Invalid local database URL."); }
if (!["postgres:", "postgresql:"].includes(url.protocol)
  || !["localhost", "127.0.0.1"].includes(url.hostname)
  || url.port !== "54322" || url.pathname !== "/postgres"
  || url.username !== "postgres" || url.search || url.hash)
  throw new Error("Only local Supabase postgres on port 54322 is allowed.");

const host = "npipe:////./pipe/dockerDesktopLinuxEngine";
const container = "supabase_db_SQL_Detective";
const env = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !key.startsWith("PG") && !key.startsWith("DOCKER_")));
env.PGPASSWORD = decodeURIComponent(url.password);
const inspection = spawnSync("docker", ["--host", host, "inspect", "--format",
  "{{json .NetworkSettings.Ports}}", container], {
  env, encoding: "utf8", timeout: 10000, windowsHide: true,
});
if (inspection.error || inspection.status !== 0)
  throw new Error("Local Docker container unavailable.");
const ports = JSON.parse(inspection.stdout);
if (!ports?.["5432/tcp"]?.some((port) => port.HostPort === "54322"))
  throw new Error("Expected local database port 54322.");

function run(sql, appName = "reward-schema-test", onOutput = () => {}) {
  const child = spawn("docker", ["--host", host, "exec", "-i",
    "-e", "PGPASSWORD", "-e", "PGAPPNAME=" + appName, container, "psql",
    "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "-d", "postgres",
    "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "", err = "";
  const timer = setTimeout(() => child.kill(), 20000);
  return new Promise((resolve, reject) => {
    child.stdout.on("data", (data) => { out += data; onOutput(out); });
    child.stderr.on("data", (data) => { err += data; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(err || "Local psql terminated."));
      else resolve(out);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(sql);
  });
}

const user = randomUUID(), challenge = randomUUID();
const identity = `select set_config('request.jwt.claim.sub','${user}',true);`;
const consume = `private.consume_objective_challenge('${challenge}','silent-platform','v1','silent-office-access')`;
let first, second;
try {
  await run(`begin;
insert into auth.users(id,instance_id,aud,role,email)
values('${user}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','${user}@example.invalid');
insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,expires_at)
values('${challenge}','${user}','silent-platform','v1','silent-office-access',now()+interval '5 minutes');
commit;`);
  let signal;
  const locked = new Promise((resolve) => { signal = resolve; });
  first = run(`begin;
${identity}
select ${consume};
\\echo CHALLENGE_LOCKED
select pg_sleep(5);
commit;`, "reward-first-" + user, (out) => {
    if (out.includes("CHALLENGE_LOCKED")) signal();
  });
  await Promise.race([locked, first.then(() => { throw new Error("Lock signal missing."); })]);
  const secondName = "reward-second-" + user;
  second = run(`begin;
${identity}
select ${consume};
commit;`, secondName);
  let waiting = false;
  for (let i = 0; i < 20 && !waiting; i++) {
    waiting = (await run(`select exists(select 1 from pg_stat_activity
      where application_name='${secondName}' and wait_event_type='Lock');`)).trim() === "t";
    if (!waiting) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const [a, b] = await Promise.all([first, second]);
  assert.ok(waiting, "Second session did not wait for the challenge lock.");
  assert.ok(a.split(/\r?\n/).includes("t"), "First consumption failed.");
  assert.ok(b.split(/\r?\n/).includes("f"), "Second consumption succeeded.");
  console.log("PASS: concurrent challenge consumption succeeds exactly once");
} finally {
  await Promise.allSettled([first, second].filter(Boolean));
  await run(`begin;
delete from auth.users where id='${user}';
commit;`);
}

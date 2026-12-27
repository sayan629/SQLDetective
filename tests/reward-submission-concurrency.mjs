// Run only against the disposable local Supabase container after approving migration.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const raw = process.env.LOCAL_SUPABASE_TEST_DATABASE_URL;
if (!raw) throw new Error("Set LOCAL_SUPABASE_TEST_DATABASE_URL.");
let url;
try {
  url = new URL(raw);
} catch {
  throw new Error("Invalid local database URL.");
}
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  url.port !== "54322" ||
  url.pathname !== "/postgres" ||
  url.username !== "postgres" ||
  url.search ||
  url.hash
)
  throw new Error("Only local Supabase postgres on port 54322 is allowed.");

const host = "npipe:////./pipe/dockerDesktopLinuxEngine";
const container = "supabase_db_SQL_Detective";
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !key.startsWith("PG") && !key.startsWith("DOCKER_"),
  ),
);
env.PGPASSWORD = decodeURIComponent(url.password);
const inspect = spawnSync(
  "docker",
  [
    "--host",
    host,
    "inspect",
    "--format",
    "{{json .NetworkSettings.Ports}}",
    container,
  ],
  { env, encoding: "utf8", timeout: 10000, windowsHide: true },
);
if (inspect.error || inspect.status !== 0)
  throw new Error("Local Docker container unavailable.");
const ports = JSON.parse(inspect.stdout);
if (!ports?.["5432/tcp"]?.some((port) => port.HostPort === "54322"))
  throw new Error("Expected local database port 54322.");

function connection(name = "reward-test") {
  const child = spawn(
    "docker",
    [
      "--host",
      host,
      "exec",
      "-i",
      "-e",
      "PGPASSWORD",
      "-e",
      "PGAPPNAME=" + name,
      container,
      "psql",
      "-h",
      "127.0.0.1",
      "-p",
      "5432",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  let out = "",
    err = "";
  const listeners = [];
  child.stdout.on("data", (chunk) => {
    out += chunk;
    for (const fn of listeners) fn(out);
  });
  child.stderr.on("data", (chunk) => {
    err += chunk;
  });
  child.stdin.on("error", () => {});
  const timer = setTimeout(() => child.kill(), 25000);
  const done = new Promise((resolve, reject) => {
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(err || "Local psql terminated."));
      else resolve(out.trim());
    });
  });
  return { child, done, onOutput: (fn) => listeners.push(fn) };
}
function run(sql, name) {
  const c = connection(name);
  c.child.stdin.end(sql);
  return c.done;
}
const user = randomUUID();
const challenge = randomUUID();
const request = randomUUID();
const identity = `set local "request.jwt.claim.sub" = '${user}';`;
const submit = (id, rows = '[["Iris Chen",2]]') =>
  `select public.submit_verified_objective_result('${challenge}','silent-platform','v1',
    'silent-office-access','[{"name":"name","type":"VARCHAR"},{"name":"visits","type":"INTEGER"}]',
    '${rows}',false,'${id}');`;
let first, second;
try {
  await run(`begin;
    insert into auth.users(id,instance_id,aud,role,email) values
      ('${user}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','${user}@example.invalid');
    insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,expires_at)
      values('${challenge}','${user}','silent-platform','v1','silent-office-access',clock_timestamp()+interval '5 minutes');
    commit;`);
  first = connection("reward-first-" + user);
  let signal;
  const locked = new Promise((resolve) => {
    signal = resolve;
  });
  first.onOutput((out) => {
    if (out.includes("USER_LOCKED")) signal();
  });
  first.child.stdin.write(`begin;
    select user_id from public.user_progress where user_id='${user}' for update;
    \\echo USER_LOCKED
  `);
  await Promise.race([
    locked,
    first.done.then(() => {
      throw new Error("Lock signal missing.");
    }),
  ]);
  const name = "reward-second-" + user;
  second = run(`begin; ${identity} ${submit(request)} commit;`, name);
  let waiting = false;
  for (let i = 0; i < 30 && !waiting; i++) {
    waiting =
      (await run(`select exists(select 1 from pg_stat_activity
      where application_name='${name}' and wait_event_type='Lock');`)) === "t";
    if (!waiting) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(waiting, "Second connection must wait on the user lock.");
  first.child.stdin.end(`${identity} ${submit(request)} commit;`);
  const [a, b] = await Promise.all([first.done, second]);
  const responseA = JSON.parse(
    a.split(/\r?\n/).find((line) => line.startsWith("{")),
  );
  const responseB = JSON.parse(b);
  assert.equal(responseA.outcome, "correct");
  assert.deepEqual(responseA, responseB);
  const counts = JSON.parse(
    await run(`select json_build_object(
    'events',(select count(*) from private.reward_events where user_id='${user}' and reward_type='objective'),
    'attempts',(select validation_attempts from public.objective_progress where user_id='${user}' and objective_id='silent-office-access'),
    'xp',(select xp from public.user_progress where user_id='${user}'));`),
  );
  assert.deepEqual(counts, { events: 1, attempts: 1, xp: 165 });
  const conflict = JSON.parse(
    await run(`begin; ${identity} ${submit(request, '[["Wrong",2]]')} commit;`),
  );
  assert.equal(conflict.outcome, "request_conflict");
  const harborChallenge = await run(`begin; ${identity}
    select challenge_id from public.issue_objective_challenge('harbor','v1','harbor-pier-access'); commit;`);
  const harborSubmit = (
    requestId,
    value,
  ) => `select public.submit_verified_objective_result(
    '${harborChallenge}','harbor','v1','harbor-pier-access',
    '[{"name":"name","type":"VARCHAR"}]','[["${value}"]]',false,'${requestId}');`;
  const parallel = await Promise.all(
    [randomUUID(), randomUUID()].map((id) =>
      run(`begin; ${identity} ${harborSubmit(id, "Mara Flint")} commit;`).then(
        JSON.parse,
      ),
    ),
  );
  assert.deepEqual(parallel.map((r) => r.outcome).sort(), [
    "challenge_consumed",
    "correct",
  ]);

  const cargoChallenge = await run(`begin; ${identity}
    select challenge_id from public.issue_objective_challenge('harbor','v1','harbor-cargo-trail'); commit;`);
  const wrong = await Promise.all(
    Array.from({ length: 7 }, () => {
      const sql = `begin; ${identity} select public.submit_verified_objective_result(
      '${cargoChallenge}','harbor','v1','harbor-cargo-trail',
      '[{"name":"label","type":"VARCHAR"},{"name":"name","type":"VARCHAR"}]',
      '[["Wrong","Wrong"]]',false,'${randomUUID()}'); commit;`;
      return run(sql).then(JSON.parse);
    }),
  );
  assert.equal(wrong.filter((r) => r.outcome === "incorrect").length, 5);
  assert.equal(wrong.filter((r) => r.outcome === "rate_limited").length, 2);
  const attempts =
    await run(`select validation_attempts from public.objective_progress
    where user_id='${user}' and objective_id='harbor-cargo-trail';`);
  assert.equal(attempts, "5");
  console.log(
    "PASS: concurrent replay, conflicting payload, single reward and challenge rate limit",
  );
} finally {
  if (first?.child.stdin.writable) first.child.stdin.end("rollback;\n");
  await Promise.allSettled([first?.done, second].filter(Boolean));
  await run(`select public.delete_account_data('${user}');`);
}

// Requires a disposable local Supabase database with all migrations.
// Use psql on PATH, or set SQL_DETECTIVE_TEST_DOCKER=1 for Docker Desktop.
// Never point this test at a shared database. The URL is restricted to the
// default local Supabase database port and is never printed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const raw = process.env.LOCAL_SUPABASE_TEST_DATABASE_URL;
if (!raw)
  throw new Error(
    "Set LOCAL_SUPABASE_TEST_DATABASE_URL to a disposable local database.",
  );
const url = new URL(raw);
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  url.port !== "54322" ||
  url.pathname !== "/postgres" ||
  url.search ||
  url.hash ||
  !url.username
)
  throw new Error(
    "Only the local Supabase postgres database on port 54322 is allowed.",
  );

const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("PG")),
);
Object.assign(env, {
  PGHOST: "127.0.0.1",
  PGPORT: "54322",
  PGDATABASE: "postgres",
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGSSLMODE: "disable",
  PGCONNECT_TIMEOUT: "5",
});

const dockerMode = process.env.SQL_DETECTIVE_TEST_DOCKER === "1";
const container = "supabase_db_SQL_Detective";
let dockerHost;
if (dockerMode) {
  if (url.username !== "postgres")
    throw new Error("Docker mode requires the local postgres user.");
  // Pin the local Docker endpoint so a remote Docker context cannot be used.
  const dockerEnv = { ...process.env };
  for (const key of [
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
  ])
    delete dockerEnv[key];
  function inspectDocker(args) {
    const result = spawnSync("docker", args, {
      env: dockerEnv,
      encoding: "utf8",
      timeout: 10000,
      windowsHide: true,
    });
    if (result.error || result.status !== 0)
      throw new Error(
        "Local Docker inspection failed. Check Docker Desktop and the local Supabase container.",
      );
    return result.stdout.trim();
  }
  dockerHost = inspectDocker([
    "context",
    "inspect",
    "--format",
    "{{.Endpoints.docker.Host}}",
  ]);
  if (
    !/^unix:\/\//.test(dockerHost) &&
    !/^npipe:\/\/\/\/\.\/pipe\/[a-zA-Z0-9_-]+$/.test(dockerHost)
  )
    throw new Error(
      "Only a local Docker socket or Windows named pipe is allowed.",
    );
  const ports = JSON.parse(
    inspectDocker([
      "--host",
      dockerHost,
      "inspect",
      "--format",
      "{{json .NetworkSettings.Ports}}",
      container,
    ]),
  );
  if (!ports?.["5432/tcp"]?.some((binding) => binding.HostPort === "54322"))
    throw new Error(
      "The local Supabase container must publish PostgreSQL on port 54322.",
    );
  for (const key of [
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
  ])
    delete env[key];
}

function run(
  sql,
  onOutput = () => {},
  applicationName = "sql-detective-local-test",
) {
  const psqlArgs = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"];
  const executable = dockerMode ? "docker" : "psql";
  const args = dockerMode
    ? [
        "--host",
        dockerHost,
        "exec",
        "-i",
        "-e",
        "PGAPPNAME=" + applicationName,
        "-e",
        "PGPASSWORD",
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
        ...psqlArgs,
      ]
    : psqlArgs;
  const child = spawn(executable, args, {
    env: { ...env, PGAPPNAME: applicationName },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "",
    error = "";
  const timer = setTimeout(() => child.kill(), 20000);
  const done = new Promise((resolve, reject) => {
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.stdout.on("data", (data) => {
      output += data;
      onOutput(output);
    });
    child.stderr.on("data", (data) => {
      error += data;
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(error || "psql terminated"));
      else resolve(output);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(sql);
  });
  return done;
}

const user = randomUUID(),
  caseId = randomUUID(),
  version = randomUUID();
const caseKey = "managed-" + version,
  objective = caseKey + "-identify";
const document = JSON.stringify({
  objectives: [
    {
      id: "identify",
      expected: { columns: [], rows: [], ordered: false },
      hints: [{ level: 1, title: "One", content: "Hint" }],
    },
  ],
});
const asPlayer = `select set_config('request.jwt.claim.sub','${user}',true);
set local role authenticated;`;
let setup = false;
try {
  // Cleanup is attempted even if the setup connection fails after COMMIT.
  setup = true;
  await run(`begin;
insert into auth.users(id,instance_id,aud,role,email)
values('${user}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','${user}@example.invalid');
insert into public.managed_cases(id,slug,document,status)
values('${caseId}','test-${caseId}','{}','published');
insert into public.managed_case_versions(id,case_id,version,document)
values('${version}','${caseId}',1,'${document}'::jsonb);
update public.managed_cases set published_version='${version}' where id='${caseId}';
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
values('${caseKey}','${objective}','[]','[]',false);
commit;`);
  let signal;
  const locked = new Promise((resolve) => {
    signal = resolve;
  });
  const first = run(
    `begin;
${asPlayer}
select public.reveal_objective_hint('${caseKey}','${objective}','${objective}-hint-1');
\\echo HINT_LOCKED
select pg_sleep(5);
commit;`,
    (out) => {
      if (out.includes("HINT_LOCKED")) signal();
    },
  );
  try {
    await Promise.race([
      locked,
      first.then(() => {
        throw new Error("Lock signal missing");
      }),
    ]);
  } catch (error) {
    await Promise.allSettled([first]);
    throw error;
  }
  const secondName = "hint-wait-" + user;
  const second = run(
    `begin;
${asPlayer}
do $test$ begin
  begin
    perform public.reveal_objective_hint('${caseKey}','${objective}','${objective}-hint-1');
    raise exception 'Duplicate reveal unexpectedly succeeded' using errcode='XX000';
  exception when raise_exception then
    if sqlerrm <> 'Hint must be revealed in order' then raise; end if;
  end;
end $test$;
commit;`,
    () => {},
    secondName,
  );
  // Observe an actual lock wait rather than relying on timing alone.
  let waiting = false;
  try {
    for (let i = 0; i < 15 && !waiting; i++) {
      const result = await run(`select exists(select 1 from pg_stat_activity
      where application_name='${secondName}' and wait_event_type='Lock');`);
      waiting = result.trim() === "t";
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally {
    await Promise.allSettled([first, second]);
  }
  await Promise.all([first, second]);
  assert.ok(waiting, "Second session did not wait on the first session's lock");
  const counts = await run(`select
    (select hints_revealed from public.objective_progress where user_id='${user}' and objective_id='${objective}'),
    (select hint_count from public.case_progress where user_id='${user}' and case_id='${caseKey}'),
    (select hints_used from public.investigation_sessions where user_id='${user}' and case_id='${caseKey}');`);
  assert.equal(counts.trim(), "1|1|1");
  console.log("PASS: concurrent duplicate reveal increments counters once");
} finally {
  if (setup)
    await run(`begin;
delete from auth.users where id='${user}';
delete from private.objective_rules where case_id='${caseKey}';
delete from private.reward_case_versions where case_id='${caseKey}' and case_version='${version}';
update public.managed_cases set published_version=null where id='${caseId}';
delete from public.managed_case_versions where case_id='${caseId}';
delete from public.managed_cases where id='${caseId}';
commit;`);
}

// Windows Docker Desktop, disposable local Supabase only. Importing this module
// does not connect. Call initialize() explicitly before creating fixtures.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

const dockerHost = "npipe:////./pipe/dockerDesktopLinuxEngine";
const db = "supabase_db_SQL_Detective";
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !k.startsWith("PG") && !k.startsWith("DOCKER_"),
  ),
);
const prefix = ["--host", dockerHost];
const users = [];
const buckets = [];
const sessions = new Set();
let ready = false;
let storageReady = false;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const id = () => randomUUID();
const uuid = (value) => {
  assert.match(
    value,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
  return value;
};
const literal = (value) => "'" + String(value).replaceAll("'", "''") + "'";

function inspect(name) {
  const result = spawnSync("docker", [...prefix, "inspect", name], {
    env: cleanEnv,
    encoding: "utf8",
    timeout: 10000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0)
    throw new Error("Local Docker inspection failed: " + name);
  const [item] = JSON.parse(result.stdout);
  assert.equal(item.State.Status, "running");
  assert.equal(
    item.Config.Labels?.["com.supabase.cli.project"],
    "SQL_Detective",
  );
  assert.equal(
    path.resolve(item.Config.Labels["com.supabase.cli.workdir"]).toLowerCase(),
    path.resolve(process.cwd()).toLowerCase(),
    "Container must belong to this workspace",
  );
  return item;
}
export function initialize(withStorage = false) {
  const raw = process.env.LOCAL_SUPABASE_TEST_DATABASE_URL;
  if (!raw) throw new Error("Set LOCAL_SUPABASE_TEST_DATABASE_URL.");
  const url = new URL(raw);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.equal(url.port, "54322");
  assert.equal(url.pathname, "/postgres");
  assert.equal(url.username, "postgres");
  assert.ok(!url.search && !url.hash);
  const item = inspect(db);
  assert.ok(
    item.NetworkSettings.Ports["5432/tcp"]?.some((p) => p.HostPort === "54322"),
  );
  cleanEnv.PGPASSWORD = decodeURIComponent(url.password);
  if (withStorage) {
    const gateway = inspect("supabase_kong_SQL_Detective");
    assert.ok(
      gateway.NetworkSettings.Ports["8000/tcp"]?.some(
        (p) => p.HostPort === "54321",
      ),
    );
    if (!process.env.LOCAL_SUPABASE_TEST_SERVICE_ROLE_KEY)
      throw new Error(
        "Set LOCAL_SUPABASE_TEST_SERVICE_ROLE_KEY for local Storage fixtures.",
      );
    storageReady = true;
  }
  ready = true;
}

// Each session is a distinct psql process. Markers only delimit trusted,
// generated SQL. Statement/idle timeouts also protect against abandoned clients.
export function session(label) {
  assert.ok(ready);
  // PostgreSQL truncates application_name to 63 bytes.
  const name =
    "rr-" + label.slice(0, 20) + "-" + id().replaceAll("-", "").slice(0, 24);
  const child = spawn(
    "docker",
    [
      ...prefix,
      "exec",
      "-i",
      "-e",
      "PGPASSWORD",
      "-e",
      "PGAPPNAME=" + name,
      db,
      "psql",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      "VERBOSITY=verbose",
      "-h",
      "127.0.0.1",
      "-p",
      "5432",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    {
      env: cleanEnv,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let pending,
    stderr = "",
    ended = false;
  const lines = createInterface({ input: child.stdout });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdin.on("error", () => {});
  lines.on("line", (line) => {
    if (!pending) return;
    if (line === pending.marker) {
      const p = pending;
      pending = undefined;
      clearTimeout(p.timer);
      p.resolve(p.output.trim());
    } else pending.output += line + "\n";
  });
  const closed = new Promise((resolve) => {
    const finish = (code) => {
      if (ended) return;
      ended = true;
      if (pending) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            stderr || "Local psql closed before completing the command.",
          ),
        );
        pending = undefined;
      }
      sessions.delete(s);
      resolve(code);
    };
    child.on("error", () => finish(-1));
    child.on("close", finish);
  });
  const s = {
    name,
    query(sql, timeout = 12000) {
      assert.ok(!pending && !ended, "Session is busy or closed");
      return new Promise((resolve, reject) => {
        const marker = "DONE_" + id();
        const timer = setTimeout(() => {
          pending = undefined;
          child.stdin.destroy();
          child.kill();
          reject(new Error("Local psql command timed out"));
        }, timeout);
        pending = { marker, timer, resolve, reject, output: "" };
        child.stdin.write(sql + "\n\\echo " + marker + "\n");
      });
    },
    async close() {
      if (!ended) {
        child.stdin.end("rollback;\n\\q\n");
        const timer = setTimeout(() => child.kill(), 2000);
        await closed;
        clearTimeout(timer);
      }
    },
  };
  sessions.add(s);
  return s;
}
export async function sql(text) {
  const s = session("single");
  try {
    await s.query(
      "set statement_timeout='10s'; set idle_in_transaction_session_timeout='15s';",
    );
    return await s.query(text);
  } finally {
    await s.close();
  }
}
export async function waitForLock(s, timeout = 1700, relation, blocker) {
  assert.ok(
    ["public.user_progress", "storage.objects", "storage.buckets"].includes(
      relation,
    ),
    "An allowed lock relation is required",
  );
  // Row-lock contention usually waits on a transaction ID. PostgreSQL can
  // expose the target tuple lock separately from the ungranted xid lock.
  const relationCheck =
    relation === "public.user_progress"
      ? " and exists(select 1 from pg_locks l where l.pid=a.pid and l.locktype='tuple' and l.relation=" +
        literal(relation) +
        "::regclass)" +
        " and exists(select 1 from pg_locks l where l.pid=a.pid and not l.granted and l.locktype in ('transactionid','tuple'))"
      : " and exists(select 1 from pg_locks l where l.pid=a.pid and not l.granted and l.relation=" +
        literal(relation) +
        "::regclass)";
  const blockerCheck = blocker
    ? " and exists(select 1 from pg_stat_activity b where b.application_name=" +
      literal(blocker.name) +
      " and b.pid=any(pg_blocking_pids(a.pid)))"
    : "";
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const result = await sql(
      "select exists(select 1 from pg_stat_activity a where application_name=" +
        literal(s.name) +
        " and wait_event_type='Lock'" +
        relationCheck +
        blockerCheck +
        ");",
    );
    if (result === "t") return;
    await delay(50);
  }
  throw new Error("Expected local session did not wait for a lock: " + s.name);
}
export const begin =
  "begin; set local statement_timeout='10s'; set local idle_in_transaction_session_timeout='15s';";
export function identity(user) {
  return (
    'set local "request.jwt.claim.sub" = \'' +
    uuid(user) +
    "'; set local role authenticated;"
  );
}
export async function createUser() {
  const user = id(),
    email = "reward-race-" + user + "@example.invalid";
  users.push({ user, email });
  await sql(`begin;
    insert into auth.users(id,instance_id,aud,role,email)
    values('${user}','00000000-0000-0000-0000-000000000000','authenticated','authenticated',${literal(email)});
    commit;`);
  return user;
}
export async function challenge(user) {
  const value = await sql(`${begin} ${identity(user)}
    select challenge_id from public.issue_objective_challenge('silent-platform','v1','silent-office-access');
    commit;`);
  return uuid(value);
}
export function submission(user, challengeId) {
  return `${identity(user)}
    select public.submit_verified_objective_result('${uuid(challengeId)}','silent-platform','v1',
      'silent-office-access','[{"name":"name","type":"VARCHAR"},{"name":"visits","type":"INTEGER"}]',
      '[["Iris Chen",2]]',false,'${id()}');`;
}
export async function seedReward(user) {
  const challengeId = await challenge(user);
  const response = JSON.parse(
    await sql(`${begin} ${submission(user, challengeId)} commit;`),
  );
  assert.equal(response.outcome, "correct");
  assert.equal(response.xp_awarded, 165);
  return challengeId;
}
export async function snapshot(user) {
  const u = uuid(user);
  return JSON.parse(
    await sql(`select jsonb_build_object(
    'auth',(select count(*) from auth.users where id='${u}'),
    'profile',(select count(*) from public.profiles where id='${u}'),
    'progress',(select to_jsonb(p) from public.user_progress p where user_id='${u}'),
    'cases',(select count(*) from public.case_progress where user_id='${u}'),
    'objectives',(select count(*) from public.objective_progress where user_id='${u}'),
    'sessions',(select count(*) from public.investigation_sessions where user_id='${u}'),
    'achievements',(select count(*) from public.user_achievements where user_id='${u}'),
    'challenges',(select count(*) from private.objective_challenges where user_id='${u}'),
    'receipts',(select count(*) from private.objective_submission_receipts where user_id='${u}'),
    'events',(select count(*) from private.reward_events where user_id='${u}')); `),
  );
}
export async function assertDeleted(user) {
  const s = await snapshot(user);
  assert.equal(s.progress, null);
  for (const [key, value] of Object.entries(s))
    if (key !== "progress") assert.equal(value, 0, key);
}
export const deletion = (user) => `set role service_role;
  select public.delete_account_data('${uuid(user)}'); reset role;`;

async function storageRequest(method, route, body, binary = false) {
  assert.ok(storageReady);
  const key = process.env.LOCAL_SUPABASE_TEST_SERVICE_ROLE_KEY;
  const response = await fetch("http://127.0.0.1:54321/storage/v1/" + route, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": binary ? "application/octet-stream" : "application/json",
    },
    body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      "Local Storage API " + method + " failed (" + response.status + ")",
    );
}
export async function createBucket(withObject = false) {
  assert.ok(storageReady);
  const bucket = "reward-race-" + id(),
    object = "fixture-" + id() + ".bin";
  assert.equal(
    await sql(
      `select exists(select 1 from storage.buckets where id=${literal(bucket)});`,
    ),
    "f",
    "Synthetic bucket name already exists",
  );
  const fixture = { bucket, object, uploaded: false };
  buckets.push(fixture);
  await storageRequest("POST", "bucket", {
    id: bucket,
    name: bucket,
    public: false,
  });
  if (withObject) {
    fixture.uploaded = true;
    await storageRequest(
      "POST",
      "object/" + bucket + "/" + object,
      Buffer.from("test fixture"),
      true,
    );
  }
  return fixture;
}
// Storage API creates real disposable fixtures. Set ownership only on those
// exact fixtures, since service-role uploads do not establish player ownership.
export async function setOwner(fixture, user, table) {
  assert.ok(["objects", "buckets"].includes(table));
  const u = uuid(user),
    b = literal(fixture.bucket),
    o = literal(fixture.object);
  const where =
    table === "objects" ? "bucket_id=" + b + " and name=" + o : "id=" + b;
  await sql(`do $do$
    declare col text; n integer; total integer := 0;
    begin
      foreach col in array array['owner_id','owner'] loop
        if exists(select 1 from information_schema.columns where table_schema='storage'
          and table_name='${table}' and column_name=col) then
          execute format('update storage.${table} set %I=%L where %s',col,'${u}',${literal(where)}) ;
          get diagnostics n = row_count;
          if n <> 1 then raise exception 'Expected exactly one synthetic Storage row'; end if;
          total := total + 1;
        end if;
      end loop;
      if total=0 then raise exception 'Storage ownership columns unavailable'; end if;
    end $do$;`);
}
export function storageWrite(fixture) {
  return `update storage.objects set updated_at=clock_timestamp()
    where bucket_id=${literal(fixture.bucket)} and name=${literal(fixture.object)}
    returning id;`;
}
export async function storageSnapshot(fixture) {
  return JSON.parse(
    await sql(`select jsonb_build_object(
    'bucket',(select to_jsonb(b) from storage.buckets b where id=${literal(fixture.bucket)}),
    'object',(select to_jsonb(o) from storage.objects o where bucket_id=${literal(fixture.bucket)}
      and name=${literal(fixture.object)}));`),
  );
}
export async function removeBucket(fixture) {
  if (!buckets.includes(fixture)) return;
  const exists = await sql(
    `select exists(select 1 from storage.buckets where id=${literal(fixture.bucket)});`,
  );
  if (exists === "f") {
    buckets.splice(buckets.indexOf(fixture), 1);
    return;
  }
  assert.equal(exists, "t");
  if (fixture.uploaded && (await storageSnapshot(fixture)).object) {
    await storageRequest("DELETE", "object/" + fixture.bucket, {
      prefixes: [fixture.object],
    });
    fixture.uploaded = false;
  }
  await storageRequest("DELETE", "bucket/" + fixture.bucket);
  buckets.splice(buckets.indexOf(fixture), 1);
}
export async function cleanup() {
  const errors = [];
  await Promise.allSettled([...sessions].map((s) => s.close()));
  for (const bucket of [...buckets]) {
    try {
      await removeBucket(bucket);
    } catch (e) {
      errors.push(e);
    }
  }
  // Never delete an account with remaining owned Storage metadata. The RPC
  // performs that check again under its own locks.
  for (const { user, email } of users) {
    try {
      const match = await sql(
        `select exists(select 1 from auth.users where id='${uuid(user)}' and email=${literal(email)});`,
      );
      if (match === "t") {
        const result = JSON.parse(await sql(deletion(user)));
        assert.equal(
          result.outcome,
          "deleted",
          "Synthetic account cleanup failed",
        );
      }
      await assertDeleted(user);
    } catch (e) {
      errors.push(e);
    }
  }
  if (errors.length)
    throw new AggregateError(
      errors,
      "Local fixture cleanup failed; inspect only generated fixtures.",
    );
}

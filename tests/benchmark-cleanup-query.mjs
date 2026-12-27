// Local Docker only. All fixtures and deletions are rolled back. Run with
// LOCAL_SUPABASE_TEST_DATABASE_URL pointing at the disposable local stack.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { initialize } from "./local-reward-race-helpers.mjs";
import { cleanupBlock } from "./cleanup-query-harness.mjs";
import assert from "node:assert/strict";

initialize();
const host = ["--host", "npipe:////./pipe/dockerDesktopLinuxEngine"];
const tag = "cleanup-bench-" + randomUUID();
const user = "md5('" + tag + ":' || n::text)::uuid";
let sql = `begin isolation level repeatable read;
  set local statement_timeout='60s'; set local lock_timeout='3s'; set local jit=off;
  do $$ begin
    if exists(select 1 from auth.users) or exists(select 1 from private.objective_challenges)
      or exists(select 1 from private.objective_submission_receipts) then
      raise exception 'Benchmark requires an empty disposable local account database';
    end if;
  end $$;
  insert into auth.users(id,instance_id,aud,role,email)
    select ${user},'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
      '${tag}-' || n || '@example.invalid' from generate_series(1,5000) n;
  insert into private.objective_challenges(user_id,case_id,case_version,objective_id,created_at,expires_at)
    select ${user},'silent-platform','v1','silent-office-access',
      case when n<=40 then now()-interval '27 hours' when n<=100 then now()-interval '2 hours' else now() end,
      case when n<=40 then now()-interval '26 hours 50 minutes' when n<=100 then now()-interval '1 hour 50 minutes' else now()+interval '10 minutes' end
    from generate_series(1,5000) n;
  insert into private.objective_submission_receipts
    (user_id,challenge_id,request_id,payload_digest,outcome,response_data,created_at)
    select c.user_id,c.id,gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect',
      '{"outcome":"incorrect"}',
      case when n<=40 then now()-interval '26 hours 55 minutes' else now()-interval '1 hour 55 minutes' end
    from generate_series(1,70) n join private.objective_challenges c on c.user_id=${user};
  analyze public.user_progress; analyze private.objective_challenges;
  analyze private.objective_submission_receipts;
`;
const blocks = {
  original: cleanupBlock(100, undefined, "original"),
  candidate: cleanupBlock(100),
};
// The two blocks are extracted from the migration files, with only the
// function return replaced by a transaction-local setting for observation.
for (let i = 0; i < 14; i++) {
  const order = i % 2 ? ["candidate", "original"] : ["original", "candidate"];
  for (const name of order) {
    sql += `savepoint trial;
      do $$ begin perform set_config('test.started',clock_timestamp()::text,true); end $$;
      ${blocks[name]}
      \\echo MEASURE_${name}_${i}
      select json_build_object('ms',extract(epoch from clock_timestamp()-current_setting('test.started')::timestamptz)*1000,
        'result',current_setting('test.cleanup_result')::jsonb);
      \\echo END_MEASURE
      rollback to trial; release trial;
    `;
  }
}
// Explain the exact candidate selectors from each source, separately.
for (const name of ["original", "candidate"]) {
  const match = blocks[name].match(/for v_user in([\s\S]*?)\n  loop/);
  assert.ok(match);
  sql += `savepoint plan;
    \\echo PLAN_${name}
    explain (analyze,buffers,format json) ${match[1].trim()};
    \\echo END_PLAN
    rollback to plan; release plan;
  `;
}
sql += "rollback;\n";
let output;
try {
  output = execFileSync(
    "docker",
    [
      ...host,
      "exec",
      "-i",
      "supabase_db_SQL_Detective",
      "psql",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { input: sql, encoding: "utf8", timeout: 180000, maxBuffer: 5e6 },
  );
} catch (error) {
  console.error(String(error.stderr ?? error.message).slice(0, 1500));
  process.exit(1);
}
const groups = { original: [], candidate: [] };
for (const m of output.matchAll(
  /MEASURE_(\w+)_(\d+)\r?\n([^\r\n]+)\r?\nEND_MEASURE/g,
)) {
  const v = JSON.parse(m[3]);
  assert.deepEqual(v.result, { receipts_deleted: 40, challenges_deleted: 70 });
  if (Number(m[2]) >= 2) groups[m[1]].push(Number(v.ms));
}
for (const [name, times] of Object.entries(groups)) {
  assert.equal(times.length, 12);
  times.sort((a, b) => a - b);
  console.log(
    name,
    JSON.stringify({
      n: times.length,
      medianMs: (times[5] + times[6]) / 2,
      p95Ms: times[11],
      receiptsDeleted: 40,
      challengesDeleted: 70,
    }),
  );
}
for (const m of output.matchAll(/PLAN_(\w+)\r?\n([\s\S]*?)\r?\nEND_PLAN/g)) {
  const p = JSON.parse(m[2])[0],
    root = p.Plan,
    nodes = [];
  const walk = (n) => {
    nodes.push({
      node: n["Node Type"],
      index: n["Index Name"],
      rows: n["Actual Rows"],
      loops: n["Actual Loops"],
    });
    for (const child of n.Plans ?? []) walk(child);
  };
  walk(root);
  console.log(
    "plan",
    m[1],
    JSON.stringify({
      ms: p["Execution Time"],
      planningMs: p["Planning Time"],
      hits: root["Shared Hit Blocks"],
      reads: root["Shared Read Blocks"],
      tempWrites: root["Temp Written Blocks"],
      nodes,
    }),
  );
}

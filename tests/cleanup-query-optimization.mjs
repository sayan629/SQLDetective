import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  initialize,
  session,
  sql,
  begin,
  id,
  createUser,
  challenge,
  submission,
  deletion,
  snapshot,
  assertDeleted,
  cleanup,
} from "./local-reward-race-helpers.mjs";
import { cleanupBlock, cleanupResult } from "./cleanup-query-harness.mjs";

initialize();
const open = [];
const connect = (name) => {
  const s = session(name);
  open.push(s);
  return s;
};
const run = async (users, batch = 100) =>
  JSON.parse(
    await sql(
      `${begin} ${cleanupBlock(batch, users)} ${cleanupResult} commit;`,
    ),
  );

// All IDs are generated here. The old and recent receipts are timestamped
// within the challenge lifetime, on opposite sides of the retention boundary.
async function fixture(user, age = "young", receipts = []) {
  const cid = id();
  const times =
    age === "old"
      ? ["27 hours", "26 hours 50 minutes", "26 hours 55 minutes"]
      : age === "boundary"
        ? ["24 hours 5 minutes", "23 hours 55 minutes"]
        : age === "active"
          ? ["1 minute", "-9 minutes", "30 seconds"]
          : ["2 hours", "1 hour 50 minutes", "1 hour 55 minutes"];
  const rows = receipts.map((kind) => {
    assert.ok(["old", "young"].includes(kind));
    const time =
      age === "boundary"
        ? kind === "old"
          ? "24 hours 2 minutes"
          : "23 hours 58 minutes"
        : kind === "old"
          ? "26 hours 55 minutes"
          : "1 hour 55 minutes";
    return `('${user}','${cid}','${id()}',decode(repeat('00',32),'hex'),
      'incorrect','{"outcome":"incorrect"}',now()-interval '${time}')`;
  });
  await sql(`begin;
    insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,created_at,expires_at)
    values('${cid}','${user}','silent-platform','v1','silent-office-access',
      now()-interval '${times[0]}',now()-interval '${times[1]}');
    ${
      rows.length
        ? `insert into private.objective_submission_receipts
      (user_id,challenge_id,request_id,payload_digest,outcome,response_data,created_at)
      values ${rows.join(",")};`
        : ""
    }
    commit;`);
  return cid;
}
async function state(cid) {
  return JSON.parse(
    await sql(`select json_build_array(
    (select count(*) from private.objective_challenges where id='${cid}'),
    (select count(*) from private.objective_submission_receipts where challenge_id='${cid}')); `),
  );
}

try {
  const users = await Promise.all(
    Array.from({ length: 5 }, () => createUser()),
  );
  const [a, b, c, d, e] = users;
  const ca = await fixture(a);
  const cb = await fixture(b, "young", ["young"]);
  const cc = await fixture(c, "old", ["old"]);
  const cd = await fixture(d, "active");
  const ce = await fixture(e, "boundary", ["old", "young"]);
  const before = await Promise.all(users.map(snapshot));
  const totals = { receipts_deleted: 0, challenges_deleted: 0 };
  // Each batch selects at most one user. A user with mixed receipts retains
  // the challenge even after its old receipt is removed.
  for (let i = 0; i < 5; i++) {
    const r = await run(users, 1);
    assert.ok(r.challenges_deleted <= 1);
    totals.receipts_deleted += r.receipts_deleted;
    totals.challenges_deleted += r.challenges_deleted;
  }
  assert.deepEqual(totals, { receipts_deleted: 2, challenges_deleted: 2 });
  assert.deepEqual(await run(users), {
    receipts_deleted: 0,
    challenges_deleted: 0,
  });
  assert.deepEqual(await Promise.all([ca, cb, cc, cd, ce].map(state)), [
    [0, 0],
    [1, 1],
    [0, 0],
    [1, 0],
    [1, 1],
  ]);
  const after = await Promise.all(users.map(snapshot));
  for (let i = 0; i < users.length; i++) {
    for (const key of [
      "auth",
      "profile",
      "progress",
      "cases",
      "objectives",
      "sessions",
      "achievements",
      "events",
    ])
      assert.deepEqual(after[i][key], before[i][key], key + " must not change");
  }
  console.log(
    "PASS retention, active challenges, mixed receipts, batch and idempotency",
  );

  // A real submission holds progress and challenge locks and creates a receipt.
  const rewardUser = await createUser();
  const expired = await fixture(rewardUser);
  const active = await challenge(rewardUser);
  const reward = connect("cleanup-reward");
  assert.equal(
    JSON.parse(await reward.query(`${begin} ${submission(rewardUser, active)}`))
      .outcome,
    "correct",
  );
  assert.deepEqual(await run([rewardUser]), {
    receipts_deleted: 0,
    challenges_deleted: 0,
  });
  assert.deepEqual(await state(expired), [1, 0]);
  await reward.query("commit;");
  assert.deepEqual(await run([rewardUser]), {
    receipts_deleted: 0,
    challenges_deleted: 1,
  });
  assert.deepEqual(await state(active), [1, 1]);
  console.log("PASS cleanup during reward and receipt creation");

  const g = await createUser(),
    h = await createUser();
  const cg = await fixture(g),
    ch = await fixture(h);
  const first = connect("cleanup-first"),
    second = connect("cleanup-second");
  assert.deepEqual(
    JSON.parse(
      await first.query(`${begin} ${cleanupBlock(100, [g])} ${cleanupResult}`),
    ),
    { receipts_deleted: 0, challenges_deleted: 1 },
  );
  // The second worker sees the old committed row for g, but skips its lock.
  const skipStarted = performance.now();
  assert.deepEqual(
    JSON.parse(
      await second.query(
        `${begin} ${cleanupBlock(100, [g, h])} ${cleanupResult} commit;`,
      ),
    ),
    { receipts_deleted: 0, challenges_deleted: 1 },
  );
  console.log(
    "Locked user skipped",
    JSON.stringify({
      skippedUsers: 1,
      elapsedMsIncludingPsql: Math.round(performance.now() - skipStarted),
    }),
  );
  await first.query("commit;");
  assert.deepEqual(await state(cg), [0, 0]);
  assert.deepEqual(await state(ch), [0, 0]);
  console.log("PASS concurrent workers and independent users");

  const deleting = await createUser();
  await fixture(deleting);
  const remove = connect("cleanup-delete");
  assert.equal(
    JSON.parse(await remove.query(`${begin} ${deletion(deleting)}`)).outcome,
    "deleted",
  );
  assert.deepEqual(await run([deleting]), {
    receipts_deleted: 0,
    challenges_deleted: 0,
  });
  await remove.query("commit;");
  await assertDeleted(deleting);
  console.log("PASS cleanup during account deletion");

  const failing = await createUser();
  const cf = await fixture(failing, "old", ["old"]);
  await assert.rejects(
    sql(`${begin} ${cleanupBlock(100, [failing])} select 1/0; commit;`),
    /division by zero/i,
  );
  assert.deepEqual(await state(cf), [1, 1]);
  assert.deepEqual(await run([failing]), {
    receipts_deleted: 1,
    challenges_deleted: 1,
  });
  console.log("PASS induced failure rollback");
} finally {
  await Promise.allSettled(open.map((s) => s.close()));
  await cleanup();
}

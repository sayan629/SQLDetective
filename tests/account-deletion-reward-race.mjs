import assert from "node:assert/strict";
import {
  initialize,
  session,
  sql,
  begin,
  createUser,
  challenge,
  submission,
  deletion,
  snapshot,
  assertDeleted,
  waitForLock,
  cleanup,
} from "./local-reward-race-helpers.mjs";

// Requires the already-installed 250004 migration. No migration commands run.
initialize();
const open = [];
const connect = (name) => {
  const s = session(name);
  open.push(s);
  return s;
};
const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
const unwrap = (result) => {
  if (result.error) throw result.error;
  return result.value;
};
try {
  // Submission obtains the progress lock first. Deletion must wait.
  {
    const user = await createUser(),
      c = await challenge(user);
    const reward = connect("reward-first");
    const response = JSON.parse(
      await reward.query(`${begin} ${submission(user, c)}`),
    );
    assert.equal(response.outcome, "correct");
    assert.equal(response.xp_awarded, 165);
    // Inspect the uncommitted reward in the same transaction as the submission.
    const counts = JSON.parse(
      await reward.query(`reset role;
      select jsonb_build_object(
        'events',(select count(*) from private.reward_events where user_id='${user}'),
        'receipts',(select count(*) from private.objective_submission_receipts where user_id='${user}'),
        'xp',(select xp from public.user_progress where user_id='${user}')); `),
    );
    assert.deepEqual(counts, { events: 1, receipts: 1, xp: 165 });
    const remove = connect("delete-waits");
    const pending = settle(remove.query(`${begin} ${deletion(user)} commit;`));
    await waitForLock(remove, 1700, "public.user_progress", reward);
    await reward.query("commit;");
    assert.equal(JSON.parse(unwrap(await pending)).outcome, "deleted");
    await assertDeleted(user);
  }
  // Deletion obtains the progress lock first. A stale JWT cannot award XP.
  {
    const user = await createUser(),
      c = await challenge(user);
    const remove = connect("delete-first");
    assert.equal(
      JSON.parse(await remove.query(`${begin} ${deletion(user)}`)).outcome,
      "deleted",
    );
    const reward = connect("reward-waits");
    const pending = settle(
      reward.query(`${begin} ${submission(user, c)} commit;`),
    );
    await waitForLock(reward, 1700, "public.user_progress", remove);
    await remove.query("commit;");
    assert.equal(
      JSON.parse(unwrap(await pending)).outcome,
      "account_unavailable",
    );
    await assertDeleted(user);
  }
  // Holding the progress row beyond the function's 3-second lock timeout
  // must leave the account and all reward-related rows unchanged.
  {
    const user = await createUser(),
      c = await challenge(user);
    const reward = connect("seed");
    assert.equal(
      JSON.parse(await reward.query(`${begin} ${submission(user, c)} commit;`))
        .outcome,
      "correct",
    );
    const before = await snapshot(user);
    const holder = connect("progress-holder");
    await holder.query(
      `${begin} select user_id from public.user_progress where user_id='${user}' for update;`,
    );
    const remove = connect("delete-timeout");
    const pending = settle(
      remove.query(`${begin} ${deletion(user)} commit;`, 12000),
    );
    await waitForLock(remove, 1700, "public.user_progress", holder);
    const result = await pending;
    assert.ok(result.error, "Deletion should fail on the lock timeout");
    assert.match(result.error.message, /lock timeout/i);
    assert.match(result.error.message, /55P03/);
    await holder.query("rollback;");
    assert.deepEqual(await snapshot(user), before);
  }
  console.log(
    "PASS: reward/deletion lock ordering, stale identity and timeout rollback",
  );
} finally {
  await Promise.allSettled(open.map((s) => s.close()));
  await cleanup();
}

import assert from "node:assert/strict";
import {
  initialize,
  session,
  begin,
  createUser,
  seedReward,
  snapshot,
  assertDeleted,
  deletion,
  waitForLock,
  createBucket,
  setOwner,
  storageWrite,
  storageSnapshot,
  removeBucket,
  cleanup,
  sql,
} from "./local-reward-race-helpers.mjs";

// Storage API is used only for randomly named local fixtures. Ownership is
// assigned on those exact metadata rows to exercise both dependency checks.
initialize(true);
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
const bucketWrite = (fixture) => {
  assert.match(fixture.bucket, /^reward-race-[0-9a-f-]{36}$/);
  return `update storage.buckets set updated_at=clock_timestamp()
    where id='${fixture.bucket}' returning id;`;
};
try {
  // A clean account is deleted along with its reward records.
  {
    const user = await createUser();
    await seedReward(user);
    assert.equal(JSON.parse(await sql(deletion(user))).outcome, "deleted");
    await assertDeleted(user);
  }
  // Test object ownership independently of bucket ownership.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket(true);
    await setOwner(fixture, user, "objects");
    const before = await snapshot(user);
    const storageBefore = await storageSnapshot(fixture);
    assert.equal(
      JSON.parse(await sql(deletion(user))).outcome,
      "storage_dependency",
    );
    assert.deepEqual(await snapshot(user), before);
    assert.deepEqual(await storageSnapshot(fixture), storageBefore);
    await removeBucket(fixture);
  }
  // Test bucket ownership with an empty bucket.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket();
    await setOwner(fixture, user, "buckets");
    const before = await snapshot(user);
    const storageBefore = await storageSnapshot(fixture);
    assert.equal(
      JSON.parse(await sql(deletion(user))).outcome,
      "storage_dependency",
    );
    assert.deepEqual(await snapshot(user), before);
    assert.deepEqual(await storageSnapshot(fixture), storageBefore);
    await removeBucket(fixture);
  }
  // A Storage metadata write that commits first is visible to the deletion
  // check after its SHARE lock is granted. The account must remain intact.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket(true);
    const before = await snapshot(user);
    const storageBefore = await storageSnapshot(fixture);
    const writer = connect("storage-first");
    // Hold the same table lock as a Storage write; set the synthetic owner
    // within this transaction, without changing any other Storage row.
    const ownerColumn = JSON.parse(
      await sql(`select coalesce(json_agg(column_name order by
      case when column_name='owner_id' then 0 else 1 end),'[]'::json)
      from information_schema.columns where table_schema='storage' and table_name='objects'
        and column_name in ('owner_id','owner');`),
    )[0];
    assert.ok(["owner_id", "owner"].includes(ownerColumn));
    assert.equal(
      (
        await writer.query(`${begin}
      update storage.objects set ${ownerColumn}='${user}'
      where bucket_id='${fixture.bucket}' and name='${fixture.object}' returning id;`)
      ).length > 0,
      true,
    );
    const remove = connect("delete-storage-waits");
    const pending = settle(remove.query(`${begin} ${deletion(user)} commit;`));
    await waitForLock(remove, 1700, "storage.objects");
    await writer.query("commit;");
    assert.equal(
      JSON.parse(unwrap(await pending)).outcome,
      "storage_dependency",
    );
    assert.deepEqual(await snapshot(user), before);
    const afterStorage = await storageSnapshot(fixture);
    assert.deepEqual(afterStorage.bucket, storageBefore.bucket);
    assert.ok(afterStorage.object, "Synthetic object must still exist");
    assert.equal(afterStorage.object[ownerColumn], user);
    await removeBucket(fixture);
  }
  // The deletion transaction's SHARE lock blocks writes even to another
  // bucket. Verify that the write resumes after commit, with a bounded wait.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket(true);
    const remove = connect("delete-storage-first");
    const start = Date.now();
    assert.equal(
      JSON.parse(await remove.query(`${begin} ${deletion(user)}`)).outcome,
      "deleted",
    );
    const writer = connect("storage-waits");
    const pending = settle(
      writer.query(`${begin} ${storageWrite(fixture)} commit;`),
    );
    await waitForLock(writer, 1700, "storage.objects");
    await remove.query("commit;");
    const written = unwrap(await pending);
    assert.ok(written, "Synthetic Storage row must be updated");
    assert.ok(
      Date.now() - start < 8000,
      "Storage lock held longer than test budget",
    );
    await assertDeleted(user);
    await removeBucket(fixture);
  }
  // A conflicting Storage writer held beyond 3 seconds must make deletion
  // fail atomically. Releasing it restores normal writes.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket(true);
    const before = await snapshot(user);
    const storageBefore = await storageSnapshot(fixture);
    const writer = connect("storage-holder");
    assert.ok(await writer.query(`${begin} ${storageWrite(fixture)}`));
    const remove = connect("storage-timeout");
    const pending = settle(
      remove.query(`${begin} ${deletion(user)} commit;`, 12000),
    );
    await waitForLock(remove, 1700, "storage.objects");
    const result = await pending;
    assert.ok(result.error, "Deletion should fail on the Storage lock timeout");
    assert.match(result.error.message, /lock timeout/i);
    assert.match(result.error.message, /55P03/);
    await writer.query("rollback;");
    assert.deepEqual(await snapshot(user), before);
    assert.deepEqual(await storageSnapshot(fixture), storageBefore);
    // A new write must succeed after the failed deletion and rollback.
    assert.ok(await sql(storageWrite(fixture)));
    await removeBucket(fixture);
  }
  // Bucket writes also wait for the deletion transaction's SHARE lock.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket();
    const before = await storageSnapshot(fixture);
    const remove = connect("delete-bucket-first");
    assert.equal(
      JSON.parse(await remove.query(`${begin} ${deletion(user)}`)).outcome,
      "deleted",
    );
    const writer = connect("bucket-waits");
    const pending = settle(
      writer.query(`${begin} ${bucketWrite(fixture)} commit;`),
    );
    await waitForLock(writer, 1700, "storage.buckets", remove);
    await remove.query("commit;");
    assert.equal(unwrap(await pending), fixture.bucket);
    const after = await storageSnapshot(fixture);
    assert.equal(after.bucket.id, fixture.bucket);
    assert.notEqual(after.bucket.updated_at, before.bucket.updated_at);
    await assertDeleted(user);
    await removeBucket(fixture);
  }
  // A bucket writer holding its lock makes deletion time out and roll back.
  {
    const user = await createUser();
    await seedReward(user);
    const fixture = await createBucket();
    const before = await snapshot(user);
    const storageBefore = await storageSnapshot(fixture);
    const writer = connect("bucket-holder");
    assert.equal(
      await writer.query(`${begin} ${bucketWrite(fixture)}`),
      fixture.bucket,
    );
    const remove = connect("delete-bucket-timeout");
    const pending = settle(
      remove.query(`${begin} ${deletion(user)} commit;`, 12000),
    );
    await waitForLock(remove, 1700, "storage.buckets", writer);
    const result = await pending;
    assert.ok(result.error, "Deletion should fail on the bucket lock timeout");
    assert.match(result.error.message, /lock timeout/i);
    assert.match(result.error.message, /55P03/);
    await writer.query("rollback;");
    assert.deepEqual(await snapshot(user), before);
    assert.deepEqual(await storageSnapshot(fixture), storageBefore);
    assert.equal(await sql(bucketWrite(fixture)), fixture.bucket);
    await removeBucket(fixture);
  }
  console.log(
    "PASS: Storage dependencies, lock waits, timeout rollback and write release",
  );
} finally {
  await Promise.allSettled(open.map((s) => s.close()));
  await cleanup();
}

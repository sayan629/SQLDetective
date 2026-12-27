-- Run on an empty disposable local Supabase database only. All fixtures roll back.
begin;
set local statement_timeout = '15s';
set local lock_timeout = '3s';
do $test$
declare
  u uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),gen_random_uuid()];
  c uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),gen_random_uuid()];
  r jsonb; n integer; receipts integer := 0; challenges integer := 0;
begin
  if exists(select 1 from auth.users) then
    raise exception 'Cleanup regression requires an empty disposable account database';
  end if;
  insert into auth.users(id,instance_id,aud,role,email)
    select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
      id::text || '@example.invalid' from unnest(u) id;
  insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,created_at,expires_at)
    select c[i],u[i],'silent-platform','v1','silent-office-access',
      case i when 3 then now()-interval '27 hours' when 4 then now()-interval '1 minute'
        when 5 then now()-interval '24 hours 5 minutes' else now()-interval '2 hours' end,
      case i when 3 then now()-interval '26 hours 50 minutes' when 4 then now()+interval '9 minutes'
        when 5 then now()-interval '23 hours 55 minutes' else now()-interval '1 hour 50 minutes' end
    from generate_subscripts(u,1) i;
  insert into private.objective_submission_receipts
    (user_id,challenge_id,request_id,payload_digest,outcome,response_data,created_at)
    select u[i],c[i],gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect',
      '{"outcome":"incorrect"}'::jsonb,
      case i when 3 then now()-interval '26 hours 55 minutes'
        when 5 then now()-interval '24 hours 2 minutes' else now()-interval '1 hour 55 minutes' end
    from unnest(array[2,3,5]) i;
  insert into private.objective_submission_receipts
    (user_id,challenge_id,request_id,payload_digest,outcome,response_data,created_at)
    values(u[5],c[5],gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect',
      '{"outcome":"incorrect"}',now()-interval '23 hours 58 minutes');
  for n in 1..5 loop
    r := private.cleanup_objective_submissions(1);
    if (r->>'challenges_deleted')::integer > 1 then raise exception 'Batch limit exceeded'; end if;
    receipts := receipts + (r->>'receipts_deleted')::integer;
    challenges := challenges + (r->>'challenges_deleted')::integer;
  end loop;
  if receipts <> 2 or challenges <> 2 then raise exception 'Unexpected cleanup counts'; end if;
  if private.cleanup_objective_submissions(100) <> '{"receipts_deleted":0,"challenges_deleted":0}'::jsonb then
    raise exception 'Cleanup not idempotent'; end if;
  if exists(select 1 from private.objective_challenges where id in (c[1],c[3]))
    or (select count(*) from private.objective_challenges where id in (c[2],c[4],c[5])) <> 3
    or (select count(*) from private.objective_submission_receipts where challenge_id=c[5]) <> 1
    or (select count(*) from private.objective_submission_receipts where challenge_id=c[2]) <> 1
    then raise exception 'Retention or active challenge protection failed'; end if;
  if exists(select 1 from public.user_progress where user_id=any(u) and xp<>0)
    or exists(select 1 from private.reward_events where user_id=any(u))
    then raise exception 'Cleanup changed rewards'; end if;
end $test$;
rollback;
select 'PASS: cleanup retention, batch and idempotency' as result;

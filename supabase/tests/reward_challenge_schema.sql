-- Disposable local Supabase only, after applying the 2B.1 migration.
-- All fixtures and mutations are rolled back. Run with ON_ERROR_STOP=1.
begin;
select set_config('test.reward_a', gen_random_uuid()::text, true);
select set_config('test.reward_b', gen_random_uuid()::text, true);
select set_config('test.reward_admin', gen_random_uuid()::text, true);
select set_config('test.reward_challenge', gen_random_uuid()::text, true);
select set_config('test.reward_expired', gen_random_uuid()::text, true);
select set_config('test.reward_case', gen_random_uuid()::text, true);
select set_config('test.reward_version', gen_random_uuid()::text, true);
insert into auth.users(id, instance_id, aud, role, email)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', id || '@example.invalid'
from unnest(array[current_setting('test.reward_a'), current_setting('test.reward_b'),
  current_setting('test.reward_admin')]) id;
insert into private.case_admins(user_id) values (current_setting('test.reward_admin')::uuid);
-- Simulate a pre-existing completed investigation and its leaderboard XP.
insert into public.case_progress(user_id,case_id,status,score,xp_earned,completed_at)
values(current_setting('test.reward_a')::uuid,'silent-platform','completed',1000,365,now());
insert into public.objective_progress(user_id,case_id,objective_id,status,xp_awarded,completed_at)
values(current_setting('test.reward_a')::uuid,'silent-platform','silent-office-access','completed',165,now());
insert into public.user_achievements(user_id,achievement_id,case_id)
values(current_setting('test.reward_a')::uuid,'first-discovery','silent-platform');
update public.user_progress set xp=365,level=2,cases_completed=1
where user_id=current_setting('test.reward_a')::uuid;

-- Publishing inserts the version before its objective rules.
insert into public.managed_cases(id,slug,document,status)
values(current_setting('test.reward_case')::uuid,'test-' || replace(current_setting('test.reward_case'),'-',''),
  '{}','draft');
insert into public.managed_case_versions(id,case_id,version,document)
values(current_setting('test.reward_version')::uuid,current_setting('test.reward_case')::uuid,1,
  '{"objectives":[{"id":"join-records","expected":{"columns":[],"rows":[],"ordered":false}}]}');
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
values('managed-' || current_setting('test.reward_version'),
  'managed-' || current_setting('test.reward_version') || '-join-records','[]','[]',false);
insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,expires_at)
values (current_setting('test.reward_challenge')::uuid,current_setting('test.reward_a')::uuid,
  'silent-platform','v1','silent-office-access',now()+interval '5 minutes');
insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,created_at,expires_at)
values (current_setting('test.reward_expired')::uuid,current_setting('test.reward_a')::uuid,
  'silent-platform','v1','silent-office-access',now()-interval '10 minutes',now()-interval '5 minutes');
-- Capture existing progress before exercising the new schema.
select set_config('test.reward_progress', (select to_jsonb(p)::text from public.user_progress p
  where user_id=current_setting('test.reward_a')::uuid), true);
select set_config('test.reward_achievements', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb)::text
  from public.user_achievements a where user_id=current_setting('test.reward_a')::uuid), true);
select set_config('test.reward_case_progress', (select to_jsonb(p)::text from public.case_progress p
  where user_id=current_setting('test.reward_a')::uuid and case_id='silent-platform'), true);

do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='private' and c.relname in
      ('reward_case_versions','reward_objectives','objective_challenges','reward_events')
      and not c.relrowsecurity) then raise exception 'RLS missing'; end if;
  if has_schema_privilege('authenticated','private','USAGE')
    or has_function_privilege('authenticated','private.consume_objective_challenge(uuid,text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.set_objective_join_designation(text,text,text,boolean)','EXECUTE')
  then raise exception 'Unexpected private or anonymous access'; end if;
  if not has_function_privilege('authenticated','public.set_objective_join_designation(text,text,text,boolean)','EXECUTE')
    or has_function_privilege('service_role','public.set_objective_join_designation(text,text,text,boolean)','EXECUTE')
    or exists (select 1 from pg_proc p,
      lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where p.oid='public.set_objective_join_designation(text,text,text,boolean)'::regprocedure
        and a.grantee=0 and a.privilege_type='EXECUTE')
  then raise exception 'Unexpected JOIN designation EXECUTE privileges'; end if;
  if has_table_privilege('authenticated','private.reward_events','INSERT')
    or has_table_privilege('authenticated','private.objective_challenges','UPDATE')
    or has_table_privilege('authenticated','private.reward_objectives','UPDATE')
  then raise exception 'Direct writes allowed'; end if;
  if not exists (select 1 from private.reward_objectives where objective_id='harbor-pier-access'
    and case_id='harbor' and case_version='v1' and join_designated)
  then raise exception 'Built-in designation missing'; end if;
  if not exists (select 1 from private.reward_objectives
    where case_version=current_setting('test.reward_version')
      and objective_id='managed-' || current_setting('test.reward_version') || '-join-records'
      and not join_designated) then raise exception 'Managed objective registration failed'; end if;
  begin
    insert into private.objective_challenges(user_id,case_id,case_version,objective_id,expires_at)
    values (current_setting('test.reward_a')::uuid,'harbor','v1','silent-office-access',now()+interval '5 minutes');
    raise exception 'Mismatched objective accepted' using errcode='XX000';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into private.objective_challenges(user_id,case_id,case_version,objective_id,expires_at)
    values (current_setting('test.reward_a')::uuid,'silent-platform','v1','silent-office-access',now()+interval '1 hour');
    raise exception 'Excessive lifetime accepted' using errcode='XX000';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.reward_a'),true);
set local role authenticated;
do $$
begin
  begin
    perform public.set_objective_join_designation('silent-platform','v1','silent-office-access',true);
    raise exception 'Player changed designation' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from private.reward_events;
    raise exception 'Player read private ledger' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Private helper is called as the database owner with simulated JWT identity.
select set_config('request.jwt.claim.sub',current_setting('test.reward_b'),true);
do $$
begin
  if private.consume_objective_challenge(current_setting('test.reward_challenge')::uuid,
    'silent-platform','v1','silent-office-access') then raise exception 'Cross-account consumption'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.reward_a'),true);
do $$
begin
  if private.consume_objective_challenge(current_setting('test.reward_expired')::uuid,
    'silent-platform','v1','silent-office-access') then raise exception 'Expired challenge consumed'; end if;
  if private.consume_objective_challenge(current_setting('test.reward_challenge')::uuid,
    'silent-platform','wrong','silent-office-access') then raise exception 'Wrong version accepted'; end if;
  if not private.consume_objective_challenge(current_setting('test.reward_challenge')::uuid,
    'silent-platform','v1','silent-office-access') then raise exception 'Valid challenge rejected'; end if;
  if private.consume_objective_challenge(current_setting('test.reward_challenge')::uuid,
    'silent-platform','v1','silent-office-access') then raise exception 'Challenge reused'; end if;
  insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance)
    values (current_setting('test.reward_a')::uuid,'silent-platform','v1','silent-office-access','objective',165,'legacy');
  begin
    insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance)
      values (current_setting('test.reward_a')::uuid,'silent-platform','v1','silent-office-access','objective',165,'legacy');
    raise exception 'Duplicate objective reward accepted' using errcode='XX000';
  exception when unique_violation then null;
  end;
  insert into private.reward_events(user_id,case_id,case_version,reward_type,xp_awarded,provenance)
    values (current_setting('test.reward_a')::uuid,'silent-platform','v1','case-completion',200,'legacy');
  begin
    insert into private.reward_events(user_id,case_id,case_version,reward_type,xp_awarded,provenance)
      values (current_setting('test.reward_a')::uuid,'silent-platform','v1','case-completion',200,'legacy');
    raise exception 'Duplicate case reward accepted' using errcode='XX000';
  exception when unique_violation then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.reward_admin'),true);
set local role authenticated;
select public.set_objective_join_designation('silent-platform','v1','silent-office-access',true);
reset role;
do $$
begin
  if not exists (select 1 from private.reward_objectives where objective_id='silent-office-access'
    and join_designated and designation_updated_by=current_setting('test.reward_admin')::uuid)
  then raise exception 'Admin designation failed'; end if;
  if (select to_jsonb(p) from public.user_progress p where user_id=current_setting('test.reward_a')::uuid)
    is distinct from current_setting('test.reward_progress')::jsonb
    or (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb)
      from public.user_achievements a where user_id=current_setting('test.reward_a')::uuid)
      is distinct from current_setting('test.reward_achievements')::jsonb
    or (select to_jsonb(p) from public.case_progress p where user_id=current_setting('test.reward_a')::uuid
      and case_id='silent-platform') is distinct from current_setting('test.reward_case_progress')::jsonb
  then raise exception 'Historical progress or achievements changed'; end if;
end $$;
rollback;
select 'PASS: reward schema ownership, uniqueness, authorization and preservation' as result;

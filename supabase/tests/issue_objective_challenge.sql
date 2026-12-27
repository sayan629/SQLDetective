-- Disposable local Supabase only. Requires 2B.1 and 2B.2 to be applied.
-- Run with psql -X -v ON_ERROR_STOP=1. All fixtures are rolled back.
begin;
do $$
begin
  if to_regprocedure('public.issue_objective_challenge(text,text,text)') is null then
    raise exception '2B.2 migration is not applied; test cannot run';
  end if;
end $$;

select set_config('test.issue_a',gen_random_uuid()::text,true);
select set_config('test.issue_b',gen_random_uuid()::text,true);
select set_config('test.issue_case',gen_random_uuid()::text,true);
select set_config('test.issue_version',gen_random_uuid()::text,true);
select set_config('test.issue_version_2',gen_random_uuid()::text,true);
select set_config('test.issue_draft',gen_random_uuid()::text,true);
select set_config('test.issue_archived',gen_random_uuid()::text,true);
insert into auth.users(id,instance_id,aud,role,email)
select id::uuid,'00000000-0000-0000-0000-000000000000','authenticated',
  'authenticated',id || '@example.invalid'
from unnest(array[current_setting('test.issue_a'),current_setting('test.issue_b')]) id;

-- Each version has an objective matching its registered result specification.
-- Only the published one may receive new challenges.
insert into public.managed_cases(id,slug,document,status)
values(current_setting('test.issue_case')::uuid,'test-' || replace(current_setting('test.issue_case'),'-',''),
  '{}','published');
insert into public.managed_case_versions(id,case_id,version,document)
values(current_setting('test.issue_version')::uuid,current_setting('test.issue_case')::uuid,1,
  '{"objectives":[{"id":"identify","expected":{"columns":[{"name":"name","kind":"text"}],"rows":[["Person"]],"ordered":false}}]}');
update public.managed_cases set published_version=current_setting('test.issue_version')::uuid
where id=current_setting('test.issue_case')::uuid;
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
values('managed-' || current_setting('test.issue_version'),
  'managed-' || current_setting('test.issue_version') || '-identify',
  '[{"name":"name","kind":"text"}]','[["Person"]]',false);

-- Change status only inside this transaction to exercise availability.
select set_config('test.issue_progress',(select to_jsonb(p)::text from public.user_progress p
  where user_id=current_setting('test.issue_a')::uuid),true);
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$
begin
  begin
    perform public.issue_objective_challenge('silent-platform','v1','silent-office-access');
    raise exception 'Anonymous issuance allowed' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
begin
  if has_function_privilege('anon','public.issue_objective_challenge(text,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.issue_objective_challenge(text,text,text)','EXECUTE')
    or has_function_privilege('service_role','public.issue_objective_challenge(text,text,text)','EXECUTE')
    or exists (select 1 from pg_proc p,
      lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where p.oid='public.issue_objective_challenge(text,text,text)'::regprocedure
        and a.grantee=0 and a.privilege_type='EXECUTE')
    or has_table_privilege('authenticated','private.objective_challenges','SELECT')
    or has_table_privilege('authenticated','private.objective_challenges','INSERT')
  then raise exception 'Unexpected challenge privileges'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='issue_objective_challenge') <> 1
  then raise exception 'Unexpected challenge overload'; end if;
end $$;

set local role authenticated;
do $$
begin
  begin
    perform public.issue_objective_challenge('silent-platform','v1','silent-office-access');
    raise exception 'Missing identity allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',current_setting('test.issue_a'),true);
set local role authenticated;
do $$
declare
  response jsonb;
  again jsonb;
  managed text := 'managed-' || current_setting('test.issue_version');
begin
  select to_jsonb(c) into response from public.issue_objective_challenge(
    'silent-platform','v1','silent-office-access') c;
  if response is null or (select count(*) from jsonb_object_keys(response)) <> 2
    or not response ?& array['challenge_id','expires_at']
    or (response->>'expires_at')::timestamptz <= clock_timestamp()
    or (response->>'expires_at')::timestamptz > clock_timestamp()+interval '15 minutes'
  then raise exception 'Unexpected response or expiry'; end if;
  perform set_config('test.issue_id',response->>'challenge_id',true);
  select to_jsonb(c) into again from public.issue_objective_challenge(
    'silent-platform','v1','silent-office-access') c;
  if response <> again then raise exception 'Active challenge was not reused'; end if;
  select to_jsonb(c) into again from public.issue_objective_challenge(
    managed,current_setting('test.issue_version'),managed || '-identify') c;
  if again->>'challenge_id' is null then raise exception 'Version 1 challenge missing'; end if;
  begin
    perform public.issue_objective_challenge('unknown','v1','silent-office-access');
    raise exception 'Unknown case allowed' using errcode='XX000';
  exception when insufficient_privilege or invalid_parameter_value then null; end;
  begin
    perform public.issue_objective_challenge('silent-platform','v2','silent-office-access');
    raise exception 'Wrong version allowed' using errcode='XX000';
  exception when insufficient_privilege or invalid_parameter_value then null; end;
  begin
    perform public.issue_objective_challenge(managed,'wrong',managed || '-identify');
    raise exception 'Wrong managed version allowed' using errcode='XX000';
  exception when insufficient_privilege or invalid_parameter_value then null; end;
  begin
    perform public.issue_objective_challenge('silent-platform','v1','harbor-pier-access');
    raise exception 'Foreign objective allowed' using errcode='XX000';
  exception when insufficient_privilege or invalid_parameter_value then null; end;
  begin
    perform public.issue_objective_challenge('silent-platform','v1','silent-office-evidence');
    raise exception 'Prerequisite bypass allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from private.objective_challenges;
    raise exception 'Private challenge read allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Publish a second immutable version of the same case, registering its
-- objective as publication does. The first version must now be rejected.
insert into public.managed_case_versions(id,case_id,version,document)
values(current_setting('test.issue_version_2')::uuid,current_setting('test.issue_case')::uuid,2,
  '{"objectives":[{"id":"identify","expected":{"columns":[{"name":"name","kind":"text"}],"rows":[["Person"]],"ordered":false}}]}');
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
values('managed-' || current_setting('test.issue_version_2'),
  'managed-' || current_setting('test.issue_version_2') || '-identify',
  '[{"name":"name","kind":"text"}]','[["Person"]]',false);
update public.managed_cases set published_version=current_setting('test.issue_version_2')::uuid
where id=current_setting('test.issue_case')::uuid;
set local role authenticated;
do $$
declare
  old_case text := 'managed-' || current_setting('test.issue_version');
  new_case text := 'managed-' || current_setting('test.issue_version_2');
  new_challenge uuid;
begin
  begin
    perform public.issue_objective_challenge(old_case,current_setting('test.issue_version'),old_case || '-identify');
    raise exception 'Stale published version allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
  select challenge_id into new_challenge from public.issue_objective_challenge(
    new_case,current_setting('test.issue_version_2'),new_case || '-identify');
  if new_challenge is null then raise exception 'Current version challenge missing'; end if;
end $$;
reset role;

-- A different user receives a distinct challenge.
select set_config('request.jwt.claim.sub',current_setting('test.issue_b'),true);
set local role authenticated;
select set_config('test.issue_b_id',challenge_id::text,true)
from public.issue_objective_challenge('silent-platform','v1','silent-office-access');
reset role;
do $$
begin
  if current_setting('test.issue_id') = current_setting('test.issue_b_id')
    or not exists (select 1 from private.objective_challenges where id=current_setting('test.issue_id')::uuid
      and user_id=current_setting('test.issue_a')::uuid and case_id='silent-platform'
      and case_version='v1' and objective_id='silent-office-access')
    or not exists (select 1 from private.objective_challenges where id=current_setting('test.issue_b_id')::uuid
      and user_id=current_setting('test.issue_b')::uuid)
  then raise exception 'Challenge ownership mismatch'; end if;
end $$;

-- Draft and archived cases must reject even an existing player's version.
update public.managed_cases set status='draft' where id=current_setting('test.issue_case')::uuid;
select set_config('request.jwt.claim.sub',current_setting('test.issue_a'),true);
set local role authenticated;
do $$
declare managed text := 'managed-' || current_setting('test.issue_version_2');
begin
  begin
    perform public.issue_objective_challenge(managed,current_setting('test.issue_version_2'),managed || '-identify');
    raise exception 'Draft case allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.managed_cases set status='archived' where id=current_setting('test.issue_case')::uuid;
set local role authenticated;
do $$
declare managed text := 'managed-' || current_setting('test.issue_version_2');
begin
  begin
    perform public.issue_objective_challenge(managed,current_setting('test.issue_version_2'),managed || '-identify');
    raise exception 'Archived case allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$
begin
  if exists (select 1 from public.case_progress where user_id=current_setting('test.issue_a')::uuid)
    or exists (select 1 from public.objective_progress where user_id=current_setting('test.issue_a')::uuid)
    or exists (select 1 from public.user_achievements where user_id=current_setting('test.issue_a')::uuid)
    or (select to_jsonb(p) from public.user_progress p where user_id=current_setting('test.issue_a')::uuid)
      is distinct from current_setting('test.issue_progress')::jsonb
  then raise exception 'Issuance changed progress or rewards'; end if;
end $$;

-- Authoritative completion unlocks the next objective and blocks reissuance
-- for the completed objective.
insert into public.case_progress(user_id,case_id)
values(current_setting('test.issue_a')::uuid,'silent-platform');
insert into public.objective_progress(user_id,case_id,objective_id,status)
values(current_setting('test.issue_a')::uuid,'silent-platform','silent-office-access','completed');
set local role authenticated;
do $$
begin
  begin
    perform public.issue_objective_challenge('silent-platform','v1','silent-office-access');
    raise exception 'Completed objective allowed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
  perform public.issue_objective_challenge('silent-platform','v1','silent-office-evidence');
end $$;
reset role;
rollback;
select 'PASS: objective challenge issuance and authorization' as result;

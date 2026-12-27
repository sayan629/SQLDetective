begin;
select set_config('sql_detective.admin',gen_random_uuid()::text,true);
select set_config('sql_detective.user',gen_random_uuid()::text,true);
insert into auth.users(id,instance_id,aud,role,email)
select id::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id||'@example.invalid'
from unnest(array[current_setting('sql_detective.admin'),current_setting('sql_detective.user')]) id;
insert into private.case_admins values(current_setting('sql_detective.admin')::uuid);
select set_config('sql_detective.doc', '{
 "title":"Test case","description":"Test","briefing":"Briefing",
 "victim":{"name":"Victim","occupation":"Clerk","cause":"Unknown"},
 "incident":{"location":"Office","date":"2026-01-01"},
 "difficulty":"Beginner","minutes":25,"cover":"",
 "tables":[{"name":"suspects","columns":[{"name":"name","type":"VARCHAR"}],"rows":[["Iris"]],"references":[]}],
 "objectives":[{"id":"identify","title":"Identify","description":"Find the suspect","instructions":"Select name",
 "requires":[],"expected":{"columns":[{"name":"name","kind":"text"}],"rows":[["Iris"]]},
 "hints":[{"level":1,"title":"One","content":"Look"},{"level":2,"title":"Two","content":"Filter"},{"level":3,"title":"Three","content":"Read name"}]}]
}' ,true);
select set_config('request.jwt.claim.sub',current_setting('sql_detective.user'),true);
set local role authenticated;
do $$
begin
 if public.is_case_admin() then raise exception 'Normal user became admin'; end if;
 begin
  perform public.manage_case('create',null,'test-case',current_setting('sql_detective.doc')::jsonb);
  raise exception 'Normal user created a case';
 exception when insufficient_privilege then null; end;
 begin
  insert into private.case_admins values(auth.uid());
  raise exception 'Self promotion allowed';
 exception when insufficient_privilege then null; end;
 begin
  update public.case_admin_audit set action='forged';
  raise exception 'Audit mutation allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('sql_detective.admin'),true);
set local role authenticated;
do $$
declare v_case uuid; v uuid; result jsonb; first_result jsonb; case_key text; objective_key text;
  challenge uuid; request_id uuid := gen_random_uuid(); awarded integer;
  columns_json jsonb := '[{"name":"name","type":"VARCHAR"}]';
  rows_json jsonb := '[["Iris"]]';
begin
 v_case := public.manage_case('create',null,'test-case',current_setting('sql_detective.doc')::jsonb);
 perform set_config('sql_detective.case',v_case::text,true);
 begin
  perform public.manage_case('create',null,'test-case',current_setting('sql_detective.doc')::jsonb);
  raise exception 'Duplicate slug allowed';
 exception when unique_violation then null; end;
 if exists(select 1 from public.published_cases() where slug='test-case') then raise exception 'Draft visible'; end if;
 perform public.manage_case('edit',v_case,'',jsonb_set(current_setting('sql_detective.doc')::jsonb,'{tables,0,name}','"bad;drop"'));
 begin
  perform public.manage_case('publish',v_case,'',null);
  raise exception 'Invalid document published' using errcode='XX000';
 exception when raise_exception then null; end;
 perform public.manage_case('edit',v_case,'',current_setting('sql_detective.doc')::jsonb);
 perform public.manage_case('publish',v_case,'',null);
 select version_id into v from public.published_cases() where slug='test-case';
 if v is null then raise exception 'Publish failed'; end if;
 case_key := 'managed-'||v::text;
 objective_key := case_key||'-identify';
 perform public.reveal_objective_hint(case_key,objective_key,objective_key||'-hint-1');
 select challenge_id into challenge from public.issue_objective_challenge(case_key,v::text,objective_key);
 result := public.submit_verified_objective_result(challenge,case_key,v::text,objective_key,
   columns_json,rows_json,false,request_id);
 if result->>'outcome' is distinct from 'case-solved' then raise exception 'Managed case completion failed: %',result; end if;
 first_result := result;
 select xp into awarded from public.user_progress where user_id=auth.uid();
 result := public.submit_verified_objective_result(challenge,case_key,v::text,objective_key,
   columns_json,rows_json,false,request_id);
 if result is distinct from first_result or
   (select xp from public.user_progress where user_id=auth.uid()) is distinct from awarded
   then raise exception 'Duplicate reward allowed'; end if;
 begin
  perform public.issue_objective_challenge(case_key,v::text,objective_key);
  raise exception 'Completed objective issued another challenge' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 perform public.manage_case('unpublish',v_case,'',null);
 perform public.manage_case('archive',v_case,'',null);
 perform public.manage_case('restore',v_case,'',null);
 if not exists(select 1 from public.case_admin_audit where case_id=v_case) then raise exception 'Audit missing'; end if;
 begin
  perform private.validate_case_document(jsonb_set(current_setting('sql_detective.doc')::jsonb,'{tables,0,name}','"bad;drop"'));
  raise exception 'Invalid table accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$
begin
 begin
  perform public.manage_case('archive',current_setting('sql_detective.case')::uuid,'',null);
  raise exception 'Anonymous mutation allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: admin authorization and lifecycle' as result;


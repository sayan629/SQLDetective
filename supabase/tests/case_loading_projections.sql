-- Run only on a disposable local Supabase database after migration 005.
begin;
select set_config('test.player', gen_random_uuid()::text, true);
select set_config('test.admin', gen_random_uuid()::text, true);
select set_config('test.case', gen_random_uuid()::text, true);
select set_config('test.current', gen_random_uuid()::text, true);
select set_config('test.old', gen_random_uuid()::text, true);
insert into auth.users(id, instance_id, aud, role, email)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', id || '@example.invalid'
from unnest(array[current_setting('test.player'), current_setting('test.admin')]) id;
insert into private.case_admins(user_id) values (current_setting('test.admin')::uuid);
select set_config('test.doc', '{
  "title":"Catalog test","description":"A case","difficulty":"Beginner","minutes":10,
  "cover":"","briefing":"Briefing","victim":{"name":"V","occupation":"Clerk","cause":"Unknown"},
  "incident":{"location":"Office","date":"2026-01-01"},
  "tables":[{"name":"people","columns":[{"name":"name","type":"VARCHAR"}],
    "rows":[["SEED_SENTINEL"]],"references":[]}],
  "objectives":[{"id":"find","title":"Find","description":"Find a person",
    "instructions":"Select name","requires":[],"expected":{"columns":[{"name":"name","kind":"text"}],
    "rows":[["ANSWER_SENTINEL"]]},"hints":[{"level":1,"title":"Hint","content":"HINT_SENTINEL"}]}]
}', true);
insert into public.managed_cases(id,slug,document,status)
values(current_setting('test.case')::uuid, 'test-' || replace(current_setting('test.case'),'-',''),
  current_setting('test.doc')::jsonb, 'published');
insert into public.managed_case_versions(id,case_id,version,document) values
  (current_setting('test.current')::uuid,current_setting('test.case')::uuid,2,current_setting('test.doc')::jsonb),
  (current_setting('test.old')::uuid,current_setting('test.case')::uuid,1,current_setting('test.doc')::jsonb);
update public.managed_cases set published_version=current_setting('test.current')::uuid
where id=current_setting('test.case')::uuid;

do $$
begin
  if not has_function_privilege('anon','public.published_case_catalog(text)','execute')
    or not has_function_privilege('authenticated','public.managed_case_briefing(uuid)','execute')
    or has_function_privilege('anon','public.admin_case_catalog(text,text,text,text,integer)','execute')
    or not has_function_privilege('authenticated','public.admin_case_catalog(text,text,text,text,integer)','execute')
  then raise exception 'Unexpected catalog privileges'; end if;
end $$;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$
declare j jsonb;
begin
  select to_jsonb(c) into j from public.published_case_catalog('test-' || replace(current_setting('test.case'),'-','')) c;
  if j is null or j ?| array['document','tables','objectives','rows']
    or j::text like '%SENTINEL%' then raise exception 'Catalog leakage'; end if;
  j := public.managed_case_briefing(current_setting('test.current')::uuid);
  if j is null or j::text like '%SENTINEL%' then raise exception 'Briefing leakage'; end if;
  if public.managed_case_briefing(current_setting('test.old')::uuid) is not null
    then raise exception 'Historical version exposed'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('test.player'),true);
set local role authenticated;
do $$
declare j jsonb;
begin
  select to_jsonb(c) into j from public.published_case_catalog('test-' || replace(current_setting('test.case'),'-','')) c;
  if j is null or j::text like '%SENTINEL%' then raise exception 'Player catalog leakage'; end if;
  if public.managed_case_version(current_setting('test.current')::uuid)::text like '%ANSWER_SENTINEL%'
    or public.managed_case_version(current_setting('test.current')::uuid)::text like '%HINT_SENTINEL%'
    then raise exception 'Player projection leakage'; end if;
  begin
    perform public.admin_case_catalog();
    raise exception 'Player obtained admin catalog';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.managed_case_versions where case_id=current_setting('test.case')::uuid)
    then raise exception 'Player obtained private history'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
set local role authenticated;
do $$
declare j jsonb;
begin
  j := public.admin_case_catalog('test-' || replace(current_setting('test.case'),'-',''));
  if not exists(select 1 from jsonb_array_elements(j->'items') x
    where x->>'id'=current_setting('test.case') and not x ? 'document')
    then raise exception 'Admin catalog missing'; end if;
  if not exists(select 1 from public.managed_case_versions where id=current_setting('test.old')::uuid
    and document::text like '%ANSWER_SENTINEL%') then raise exception 'Admin history unavailable'; end if;
end $$;
reset role;
rollback;
select 'PASS: catalog projections and authorization' as result;

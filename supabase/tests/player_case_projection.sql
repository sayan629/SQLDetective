-- Run on a disposable local Supabase database after all migrations.
-- Creates synthetic users and versions inside a transaction, then rolls back.
begin;
select set_config('test.player_a', gen_random_uuid()::text, true);
select set_config('test.player_b', gen_random_uuid()::text, true);
select set_config('test.admin', gen_random_uuid()::text, true);
select set_config('test.case', gen_random_uuid()::text, true);
select set_config('test.version', gen_random_uuid()::text, true);
select set_config('test.old', gen_random_uuid()::text, true);
insert into auth.users(id, instance_id, aud, role, email)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', id || '@example.invalid'
from unnest(array[current_setting('test.player_a'), current_setting('test.player_b'), current_setting('test.admin')]) id;
insert into private.case_admins(user_id) values (current_setting('test.admin')::uuid);
insert into public.managed_cases(id,slug,document,status)
values(current_setting('test.case')::uuid, 'test-' || replace(current_setting('test.case'),'-',''),
  '{}'::jsonb, 'published');
-- Deliberate private sentinel fields test the allowlist at every level.
select set_config('test.document', '{
  "title":"Test", "description":"Test", "briefing":"Test",
  "difficulty":"Beginner", "minutes":10, "cover":"",
  "victim":{"name":"Test","occupation":"Clerk","cause":"Unknown","secret":"PRIVATE_SENTINEL"},
  "incident":{"location":"Office","date":"2026-01-01"},
  "tables":[{"name":"people","columns":[{"name":"name","type":"VARCHAR"}],
    "rows":[["Person"]],"references":[],"secret":"PRIVATE_SENTINEL"}],
  "objectives":[{"id":"identify","title":"Identify","description":"Find a person",
    "instructions":"Return name","requires":[],"expected":{"columns":[{"name":"name","kind":"text"}],
    "rows":[["Person"]],"secret":"PRIVATE_SENTINEL"},"hints":[
      {"level":1,"title":"One","content":"PRIVATE_SENTINEL"},
      {"level":2,"title":"Two","content":"PRIVATE_SENTINEL"},
      {"level":3,"title":"Three","content":"PRIVATE_SENTINEL"}]}],
  "scoring":{"secret":"PRIVATE_SENTINEL"}
}', true);
-- A legacy/imported version may have fewer than three hints.
select set_config('test.document', (
  jsonb_set(current_setting('test.document')::jsonb, '{objectives}',
    (current_setting('test.document')::jsonb->'objectives') || '[{
      "id":"limited","title":"Limited","description":"Inspect records",
      "instructions":"Return name","requires":[],
      "expected":{"columns":[{"name":"name","kind":"text"}],"rows":[["Person"]]},
      "hints":[{"level":1,"title":"One","content":"First"},
               {"level":2,"title":"Two","content":"Second"}]
    }]'::jsonb)
)::text, true);
update public.managed_cases set document=current_setting('test.document')::jsonb
where id=current_setting('test.case')::uuid;
insert into public.managed_case_versions(id,case_id,version,document) values
  (current_setting('test.version')::uuid,current_setting('test.case')::uuid,2,current_setting('test.document')::jsonb),
  (current_setting('test.old')::uuid,current_setting('test.case')::uuid,1,current_setting('test.document')::jsonb);
update public.managed_cases set published_version=current_setting('test.version')::uuid where id=current_setting('test.case')::uuid;
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
values ('managed-' || current_setting('test.version'), 'managed-' || current_setting('test.version') || '-identify',
  '[{"name":"name","kind":"text"}]', '[["Person"]]', false);
insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,mandatory,expected_ordered)
values ('managed-' || current_setting('test.version'), 'managed-' || current_setting('test.version') || '-limited',
  '[{"name":"name","kind":"text"}]', '[["Person"]]', false, false);

-- Administrators use authenticated table reads guarded by RLS, never a
-- privileged version of the player RPC. Check effective execution privileges.
do $$
begin
  if not has_function_privilege('anon','public.managed_case_version(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.managed_case_version(uuid)','EXECUTE')
    or has_function_privilege('anon','public.reveal_objective_hint(text,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.reveal_objective_hint(text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.revealed_managed_hint(text,text,text)','EXECUTE')
    or has_function_privilege('authenticated','private.player_case_document(jsonb)','EXECUTE')
    or has_function_privilege('anon','public.manage_case(text,uuid,text,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.manage_case(text,uuid,text,jsonb)','EXECUTE')
  then raise exception 'Unexpected function execution grants'; end if;
end $$;

select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$
declare d jsonb;
begin
  select document into d from public.published_cases() where version_id=current_setting('test.version')::uuid;
  if d is null or d::text like '%PRIVATE_SENTINEL%' or (d->'objectives'->0) ? 'expected'
    or d ? 'scoring' or (d->'objectives'->0->'hints'->0) ?| array['title','content'] then
    raise exception 'Public projection leaked or missing';
  end if;
  if public.managed_case_version(current_setting('test.old')::uuid) is not null then
    raise exception 'Anonymous historical access';
  end if;
  begin
    perform public.revealed_managed_hint('managed-' || current_setting('test.version'),
      'managed-' || current_setting('test.version') || '-identify',
      'managed-' || current_setting('test.version') || '-identify-hint-1');
    raise exception 'Anonymous hint access';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('test.player_a'),true);
set local role authenticated;
do $$
declare c text := 'managed-' || current_setting('test.version');
  o text := c || '-identify'; limited text := c || '-limited'; h jsonb;
  challenge uuid; request_id uuid := gen_random_uuid(); first_result jsonb;
  columns_json jsonb := '[{"name":"name","type":"VARCHAR"}]';
  rows_json jsonb := '[["Person"]]'; awarded integer;
  before_hints integer;
begin
  if public.is_case_admin() then raise exception 'Ordinary user became admin'; end if;
  if exists(select 1 from public.managed_case_versions where case_id=current_setting('test.case')::uuid) then
    raise exception 'Ordinary user read private versions';
  end if;
  if exists(select 1 from public.managed_cases where id=current_setting('test.case')::uuid) then
    raise exception 'Ordinary user read private draft';
  end if;
  if public.managed_case_version(current_setting('test.old')::uuid) is not null then raise exception 'Unowned history exposed'; end if;
  begin
    perform public.reveal_objective_hint(c,o,o || '-hint-2');
    raise exception 'Skipped hint allowed';
  exception when raise_exception then
    if sqlerrm = 'Skipped hint allowed' then raise; end if;
  end;
  begin
    perform public.reveal_objective_hint(c,o,null);
    raise exception 'Null hint allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reveal_objective_hint(c,c || '-missing',o || '-hint-1');
    raise exception 'Unknown objective allowed';
  exception when raise_exception then
    if sqlerrm = 'Unknown objective allowed' then raise; end if;
  end;
  -- A mismatched hint ID and a nonexistent level must not create progress.
  begin
    perform public.reveal_objective_hint(c,limited,limited || '-hint-3');
    raise exception 'Nonexistent hint allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reveal_objective_hint(c,limited,o || '-hint-1');
    raise exception 'Mismatched hint allowed';
  exception when invalid_parameter_value then null;
  end;
  if exists(select 1 from public.case_progress where user_id=auth.uid() and case_id=c)
    or exists(select 1 from public.objective_progress where user_id=auth.uid() and case_id=c)
    or exists(select 1 from public.investigation_sessions where user_id=auth.uid() and case_id=c)
  then raise exception 'Rejected request created progress'; end if;
  perform public.reveal_objective_hint(c,limited,limited || '-hint-1');
  perform public.reveal_objective_hint(c,limited,limited || '-hint-2');
  select hint_count into before_hints from public.case_progress where user_id=auth.uid() and case_id=c;
  begin
    perform public.reveal_objective_hint(c,limited,limited || '-hint-3');
    raise exception 'Missing third hint allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reveal_objective_hint(c,limited,limited || '-hint-2');
    raise exception 'Repeated hint allowed';
  exception when raise_exception then
    if sqlerrm = 'Repeated hint allowed' then raise; end if;
  end;
  if before_hints <> 2
    or (select hint_count from public.case_progress where user_id=auth.uid() and case_id=c) <> 2
    or (select hints_revealed from public.objective_progress where user_id=auth.uid() and case_id=c and objective_id=limited) <> 2
    or (select hints_used from public.investigation_sessions where user_id=auth.uid() and case_id=c) <> 2
  then raise exception 'Rejected request changed hint counters'; end if;
  perform public.reveal_objective_hint(c,o,o || '-hint-1');
  h := public.revealed_managed_hint(c,o,o || '-hint-1');
  if h->>'content' <> 'PRIVATE_SENTINEL' then raise exception 'Revealed hint missing'; end if;
  begin
    perform public.revealed_managed_hint(c,o,o || '-hint-2');
    raise exception 'Unrevealed hint allowed';
  exception when insufficient_privilege then null;
  end;
  perform public.reveal_objective_hint(c,o,o || '-hint-2');
  perform public.reveal_objective_hint(c,o,o || '-hint-3');
  select challenge_id into challenge from public.issue_objective_challenge(
    c,current_setting('test.version'),o);
  h := public.submit_verified_objective_result(challenge,c,current_setting('test.version'),
    o,columns_json,rows_json,false,request_id);
  if h->>'outcome' <> 'case-solved' then raise exception 'Managed completion failed'; end if;
  first_result := h;
  awarded := (select xp from public.user_progress where user_id=auth.uid());
  h := public.submit_verified_objective_result(challenge,c,current_setting('test.version'),
    o,columns_json,rows_json,false,request_id);
  if h is distinct from first_result or
    (select xp from public.user_progress where user_id=auth.uid()) is distinct from awarded
    then raise exception 'Replay changed the reward'; end if;
  begin
    perform public.issue_objective_challenge(c,current_setting('test.version'),o);
    raise exception 'Completed objective issued another challenge' using errcode='XX000';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Only player A owns this historical version.
insert into public.case_progress(user_id,case_id)
values(current_setting('test.player_a')::uuid,'managed-' || current_setting('test.old'));
select set_config('request.jwt.claim.sub',current_setting('test.player_a'),true);
set local role authenticated;
do $$
begin
  if public.managed_case_version(current_setting('test.old')::uuid) is null then
    raise exception 'Owner could not resume historical version';
  end if;
  if public.managed_case_version(current_setting('test.old')::uuid)::text like '%PRIVATE_SENTINEL%' then
    raise exception 'Historical projection leaked';
  end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('test.player_b'),true);
set local role authenticated;
do $$
begin
  if public.managed_case_version(current_setting('test.old')::uuid) is not null then
    raise exception 'Other player historical version exposed';
  end if;
  begin
    perform public.revealed_managed_hint('managed-' || current_setting('test.version'),
      'managed-' || current_setting('test.version') || '-identify',
      'managed-' || current_setting('test.version') || '-identify-hint-1');
    raise exception 'Other player hint exposed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.manage_case('archive',current_setting('test.case')::uuid,null,null);
    raise exception 'Ordinary user managed case';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
set local role authenticated;
do $$
begin
  if not public.is_case_admin() or not exists (
    select 1 from public.managed_case_versions where id=current_setting('test.old')::uuid
      and document::text like '%PRIVATE_SENTINEL%'
  ) or not exists (
    select 1 from public.managed_cases where id=current_setting('test.case')::uuid
      and document::text like '%PRIVATE_SENTINEL%'
  ) then raise exception 'Admin private access failed'; end if;
  if public.managed_case_version(current_setting('test.version')::uuid)::text like '%PRIVATE_SENTINEL%' then
    raise exception 'Player RPC returned private data to admin';
  end if;
end $$;
reset role;
rollback;
select 'PASS: player projection and hint authorization' as result;

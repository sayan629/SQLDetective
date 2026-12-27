-- Disposable local Supabase only, after applying Step 2B.3. All changes roll back.
-- Run with psql -X -v ON_ERROR_STOP=1.
begin;

do $$
#variable_conflict use_variable
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  parent_id uuid := gen_random_uuid(); version_id uuid := gen_random_uuid();
  version2 uuid := gen_random_uuid(); case_id text := 'managed-' || version_id::text;
  case2 text := 'managed-' || version2::text; objective text; challenge uuid;
  request uuid; first_result jsonb; result jsonb; doc jsonb; i integer; before_xp integer;
  old_challenge uuid := gen_random_uuid(); fresh_challenge uuid := gen_random_uuid(); rate_challenge uuid;
  version3 uuid := gen_random_uuid(); case3 text; original_challenge uuid; receipt_count integer;
  cols jsonb := '[{"name":"name","type":"VARCHAR"}]';
  rows_ok jsonb := '[["Ada"]]'; rows_bad jsonb := '[["Wrong"]]';
begin
  if to_regprocedure('public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid)') is null
    then raise exception 'Step 2B.3 is not installed'; end if;
  if has_function_privilege('authenticated','public.submit_objective_result(text,text,jsonb,jsonb,boolean)','EXECUTE')
    or has_function_privilege('anon','public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.delete_account_data(uuid)','EXECUTE')
    or has_table_privilege('authenticated','private.objective_submission_receipts','SELECT')
    or has_table_privilege('authenticated','private.objective_submission_receipts','DELETE')
    then raise exception 'Unexpected player privileges'; end if;
  insert into auth.users(id,instance_id,aud,role,email)
    select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id::text || '@example.invalid'
    from unnest(array[a,b,c]) id;
  insert into public.managed_cases(id,slug,document,status)
    values(parent_id,'test-' || replace(parent_id::text,'-',''),'{}','draft');
  select jsonb_build_object('objectives',jsonb_agg(jsonb_build_object(
    'id','obj_' || n,'expected',jsonb_build_object('columns','[{"name":"name","kind":"text"}]'::jsonb,
      'rows',rows_ok,'ordered',n=1)) order by n))
    into doc from generate_series(1,10) n;
  insert into public.managed_case_versions(id,case_id,version,document) values(version_id,parent_id,1,doc);
  for i in 1..10 loop
    objective := case_id || '-obj_' || i;
    insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
      values(case_id,objective,'[{"name":"name","kind":"text"}]',rows_ok,i=1);
    if i<=3 then update private.reward_objectives set join_designated=true
      where objective_id=objective; end if;
  end loop;
  update public.managed_cases set status='published',published_version=version_id where id=parent_id;

  perform set_config('request.jwt.claim.sub',a::text,true);
  select challenge_id into challenge from public.issue_objective_challenge(case_id,version_id::text,case_id || '-obj_1');
  request := gen_random_uuid();
  first_result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,false,request);
  if first_result->>'outcome' <> 'correct' or (first_result->>'xp_awarded')::int <> 165 then
    raise exception 'First award failed: %',first_result; end if;
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,false,request);
  if result is distinct from first_result then raise exception 'Replay response changed'; end if;
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_bad,false,request);
  if result->>'outcome' <> 'request_conflict' then raise exception 'Changed replay accepted'; end if;
  if (select validation_attempts from public.objective_progress where user_id=a and objective_id=case_id || '-obj_1') <> 1
    then raise exception 'Replay counted as attempt'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,false,request);
  if result->>'outcome' <> 'challenge_mismatch' then raise exception 'Cross-user challenge accepted'; end if;
  select challenge_id into challenge from public.issue_objective_challenge(case_id,version_id::text,case_id || '-obj_1');
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,true,gen_random_uuid());
  if result->>'outcome' <> 'truncated' then raise exception 'Truncated result accepted'; end if;
  for i in 1..5 loop
    result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_bad,false,gen_random_uuid());
    if result->>'outcome' <> 'incorrect' then raise exception 'Incorrect result not recorded'; end if;
  end loop;
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,false,gen_random_uuid());
  if result->>'outcome' <> 'rate_limited' then raise exception 'Challenge limit bypassed'; end if;
  if (select xp from public.user_progress where user_id=b) <> 0 then raise exception 'Incorrect result granted XP'; end if;
  if (select validation_attempts from public.objective_progress where user_id=b and objective_id=case_id || '-obj_1') <> 5
    then raise exception 'Truncated result counted'; end if;
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,
    (select jsonb_agg(rows_ok->0) from generate_series(1,501)),false,gen_random_uuid());
  if result->>'outcome' <> 'row_limit_exceeded' then raise exception 'Row limit missing'; end if;
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,
    jsonb_build_array(jsonb_build_array(repeat('x',270000))),false,gen_random_uuid());
  if result->>'outcome' <> 'payload_too_large' then raise exception 'Payload limit missing'; end if;

  perform set_config('request.jwt.claim.sub',a::text,true);
  for i in 2..10 loop
    objective := case_id || '-obj_' || i;
    select challenge_id into challenge from public.issue_objective_challenge(case_id,version_id::text,objective);
    result := public.submit_verified_objective_result(challenge,case_id,version_id::text,objective,cols,rows_ok,false,gen_random_uuid());
    if result->>'outcome' <> (case when i=10 then 'case-solved' else 'correct' end)
      then raise exception 'Objective % failed: %',i,result; end if;
    if i=2 and exists(select 1 from public.user_achievements where user_id=a and achievement_id='join-specialist')
      then raise exception 'JOIN Specialist awarded early'; end if;
    if i=3 and not exists(select 1 from public.user_achievements where user_id=a and achievement_id='join-specialist')
      then raise exception 'JOIN Specialist missing'; end if;
    if i=9 and exists(select 1 from public.user_achievements where user_id=a and achievement_id='sql-explorer')
      then raise exception 'SQL Explorer awarded early'; end if;
  end loop;
  if (select count(*) from private.reward_events where user_id=a and provenance='verified' and reward_type='objective') <> 10
    or (select count(*) from private.reward_events where user_id=a and provenance='verified' and reward_type='case-completion') <> 1
    or (select xp from public.user_progress where user_id=a) <> 1850
    or not exists(select 1 from public.user_achievements where user_id=a and achievement_id='sql-explorer')
    or not exists(select 1 from public.user_achievements where user_id=a and achievement_id='join-specialist')
    then raise exception 'Verified rewards or achievements incorrect'; end if;
  perform public.record_query_attempt('harbor',repeat('a',64),true,true);
  if (select xp from public.user_progress where user_id=a) <> 1850 then raise exception 'Telemetry changed XP'; end if;
  if private.check_verified_result(cols,'[["B"],["A"]]', '[{"name":"name","kind":"text"}]',
      '[["A"],["B"]]',false,true) <> 'incorrect'
    or private.check_verified_result(cols,'[["B"],["A"]]', '[{"name":"name","kind":"text"}]',
      '[["A"],["B"]]',false,false) <> 'correct'
    or private.check_verified_result(cols,'[["A"]]', '[{"name":"name","kind":"text"}]',
      '[["A"],["A"]]',false,false) <> 'incomplete'
    then raise exception 'Comparison semantics changed'; end if;
  begin
    delete from private.objective_challenges where id=challenge;
    raise exception 'Referenced challenge deleted' using errcode='XX000';
  exception when foreign_key_violation then null; end;
  perform private.cleanup_objective_submissions(100);
  if not exists(select 1 from private.objective_submission_receipts where user_id=a)
    then raise exception 'Cleanup removed retained receipts'; end if;
  result := public.delete_account_data(b);
  if result->>'outcome' <> 'deleted' or exists(select 1 from auth.users where id=b)
    or exists(select 1 from private.objective_submission_receipts where user_id=b)
    or exists(select 1 from private.objective_challenges where user_id=b)
    then raise exception 'Account deletion failed'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  result := public.submit_verified_objective_result(challenge,case_id,version_id::text,case_id || '-obj_1',cols,rows_ok,false,gen_random_uuid());
  if result->>'outcome' <> 'account_unavailable' then raise exception 'Deleted JWT accepted'; end if;
  if not exists(select 1 from auth.users where id=a) then raise exception 'Other account deleted'; end if;
  -- Legacy ledger entries never count toward the two verified achievements.
  insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance)
    select c,r.case_id,'v1',r.objective_id,'objective',100,'legacy'
    from private.objective_rules r where r.case_id in ('silent-platform','harbor');
  -- Include additional legacy events from the fixture's managed version.
  insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance)
  select c,r.case_id,version_id::text,r.objective_id,'objective',100,'legacy'
    from private.objective_rules r where r.case_id='managed-' || version_id::text;
  perform private.refresh_verified_achievements(c,'silent-platform');
  if exists(select 1 from public.user_achievements where user_id=c and achievement_id in ('sql-explorer','join-specialist'))
    or (select xp from public.user_progress where user_id=c) <> 0
    then raise exception 'Legacy events counted as verified'; end if;
  -- Old receipts can be cleaned only after both time conditions have passed.
  insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,created_at,expires_at)
    values(old_challenge,c,'silent-platform','v1','silent-office-access',now()-interval '25 hours 10 minutes',now()-interval '25 hours'),
      (fresh_challenge,c,'silent-platform','v1','silent-office-access',now()-interval '20 minutes',now()-interval '10 minutes');
  insert into private.objective_submission_receipts(user_id,challenge_id,request_id,payload_digest,outcome,response_data,created_at)
    values(c,old_challenge,gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect','{"outcome":"incorrect"}',now()-interval '25 hours'),
      (c,fresh_challenge,gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect','{"outcome":"incorrect"}',now()-interval '10 minutes');
  perform private.cleanup_objective_submissions(100);
  if exists(select 1 from private.objective_challenges where id=old_challenge)
    or not exists(select 1 from private.objective_submission_receipts where challenge_id=fresh_challenge)
    then raise exception 'Receipt retention violated'; end if;
  -- A different challenge cannot bypass the rolling user incorrect limit.
  for i in 1..3 loop
    rate_challenge := gen_random_uuid();
    insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,expires_at)
      values(rate_challenge,c,'harbor','v1','harbor-pier-access',now()+interval '5 minutes');
    insert into private.objective_submission_receipts(user_id,challenge_id,request_id,payload_digest,outcome,response_data)
      select c,rate_challenge,gen_random_uuid(),decode(repeat('00',32),'hex'),'incorrect','{"outcome":"incorrect"}'::jsonb
      from generate_series(1,5);
  end loop;
  perform set_config('request.jwt.claim.sub',c::text,true);
  select challenge_id into challenge from public.issue_objective_challenge('silent-platform','v1','silent-office-access');
  result := public.submit_verified_objective_result(challenge,'silent-platform','v1','silent-office-access',
    cols,rows_ok,false,gen_random_uuid());
  if result->>'outcome' <> 'rate_limited' or result->>'reason' <> 'user_incorrect_window'
    then raise exception 'User-wide rate limit bypassed: %',result; end if;
  begin
    perform public.issue_objective_challenge('silent-platform','v1','silent-office-evidence');
    raise exception 'Prerequisite bypassed' using errcode='XX000';
  exception when insufficient_privilege then null; end;
  -- A failing account deletion must restore its receipts and challenges.
  create table private.test_account_delete_blocker(user_id uuid references auth.users(id) on delete restrict);
  insert into private.test_account_delete_blocker values(c);
  select count(*) into receipt_count from private.objective_submission_receipts where user_id=c;
  begin
    perform public.delete_account_data(c);
    raise exception 'Blocked account deletion succeeded' using errcode='XX000';
  exception when foreign_key_violation then null; end;
  if not exists(select 1 from auth.users where id=c)
    or (select count(*) from private.objective_submission_receipts where user_id=c) <> receipt_count
    then raise exception 'Account deletion did not roll back'; end if;
  if private.managed_rule_ordering(case2,case2 || '-obj_1',cols,rows_ok) is not null
    then raise exception 'Missing version resolved'; end if;
  -- Verify explicit malformed ordering cannot be published or registered.
  insert into public.managed_case_versions(id,case_id,version,document) values(version2,parent_id,2,
    '{"objectives":[{"id":"obj_1","expected":{"columns":[{"name":"name","kind":"text"}],"rows":[["Ada"]],"ordered":"true"}}]}');
  begin
    insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
      values(case2,case2 || '-obj_1','[{"name":"name","kind":"text"}]',rows_ok,false);
    raise exception 'Malformed ordering accepted' using errcode='XX000';
  exception when raise_exception then
    if sqlerrm = 'Malformed ordering accepted' then raise; end if;
  end;
  -- A superseded version cannot submit even with a previously valid challenge.
  case3 := 'managed-' || version3::text;
  insert into public.managed_case_versions(id,case_id,version,document) values(version3,parent_id,3,doc);
  insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,expected_ordered)
    values(case3,case3 || '-obj_1','[{"name":"name","kind":"text"}]',rows_ok,true);
  update public.managed_cases set published_version=version3 where id=parent_id;
  select id into original_challenge from private.objective_challenges
    where user_id=a and objective_id=case_id || '-obj_1';
  perform set_config('request.jwt.claim.sub',a::text,true);
  result := public.submit_verified_objective_result(original_challenge,case_id,version_id::text,
    case_id || '-obj_1',cols,rows_ok,false,gen_random_uuid());
  if result->>'outcome' <> 'stale_version' then raise exception 'Stale version accepted'; end if;
  if private.check_verified_result(cols,'[[null],["Ada"]]', '[{"name":"name","kind":"text"}]',
      '[["Ada"],[null]]',false,false) <> 'correct'
    or private.check_verified_result(cols,'[["Ada"]]', '[{"name":"name","kind":"text"}]',
      '[["Ada"],["Ada"]]',false,false) <> 'incomplete'
    then raise exception 'Null or duplicate comparison failed'; end if;
end;
$$;
rollback;

-- Run after both migrations in Supabase SQL Editor. All fixtures roll back.
begin;
select set_config('sql_detective.lb_a',gen_random_uuid()::text,true);
select set_config('sql_detective.lb_b',gen_random_uuid()::text,true);
select set_config('sql_detective.lb_c',gen_random_uuid()::text,true);
select set_config('sql_detective.lb_d',gen_random_uuid()::text,true);
insert into auth.users(id,instance_id,aud,role,email)
select id::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id || '@example.invalid'
from unnest(array[current_setting('sql_detective.lb_a'),current_setting('sql_detective.lb_b'),current_setting('sql_detective.lb_c'),current_setting('sql_detective.lb_d')]) id;
update public.profiles set display_name='Leaderboard Test' where id in
(current_setting('sql_detective.lb_a')::uuid,current_setting('sql_detective.lb_b')::uuid,current_setting('sql_detective.lb_c')::uuid,current_setting('sql_detective.lb_d')::uuid);
update public.user_progress set xp=100 where user_id in (current_setting('sql_detective.lb_a')::uuid,current_setting('sql_detective.lb_b')::uuid);
insert into public.case_progress(user_id,case_id,status) values(current_setting('sql_detective.lb_b')::uuid,'harbor','completed');

select set_config('request.jwt.claim.sub',current_setting('sql_detective.lb_a'),true);
set local role authenticated;
do $$
declare a jsonb; b jsonb; c jsonb; d jsonb;
begin
  a := public.global_leaderboard('Leaderboard Test',0,1);
  b := public.global_leaderboard('Leaderboard Test',1,1);
  c := public.global_leaderboard('Leaderboard Test',2,1);
  d := public.global_leaderboard('Leaderboard Test',3,1);
  if (a->>'total')::integer <> 4 or (a->'rows'->0->>'completed')::integer <> 1
    or (b->'rows'->0->>'xp')::integer <> 100 or (c->'rows'->0->>'xp')::integer <> 0 then
    raise exception 'Ranking or pagination failed';
  end if;
  if (c->'rows'->0->>'key')::uuid >= (d->'rows'->0->>'key')::uuid then
    raise exception 'Tie ordering failed';
  end if;
  if a->'current'->>'key' <> b->'rows'->0->>'key' then raise exception 'Current rank failed'; end if;
  if (select count(*) from jsonb_object_keys(a->'rows'->0)) <> 7 or
    (a->'rows'->0) ?| array['id','user_id','email','case_id'] then raise exception 'Private fields exposed'; end if;
  begin
    update public.user_progress set xp=999999 where user_id=auth.uid();
    raise exception 'XP write allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$
begin
  if public.global_leaderboard('Leaderboard Test',0,1)->'current' <> 'null'::jsonb then raise exception 'Anonymous current leaked'; end if;
  begin
    perform 1 from public.profiles;
    raise exception 'Anonymous profile access allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
select 'PASS: leaderboard ranking and permissions' as result;

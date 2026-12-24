-- Run in the Supabase SQL Editor after the Phase 10 migration.
-- This test creates two temporary auth users and rolls back every change.
begin;

select set_config('sql_detective.test_a', gen_random_uuid()::text, true);
select set_config('sql_detective.test_b', gen_random_uuid()::text, true);

insert into auth.users (id, instance_id, aud, role, email)
values
  (current_setting('sql_detective.test_a')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sql-detective-rls-a-' || current_setting('sql_detective.test_a') || '@example.invalid'),
  (current_setting('sql_detective.test_b')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sql-detective-rls-b-' || current_setting('sql_detective.test_b') || '@example.invalid');

-- The auth trigger must create a profile and user_progress row for each user.
do $$
begin
  if (select count(*) from public.profiles where id in (current_setting('sql_detective.test_a')::uuid, current_setting('sql_detective.test_b')::uuid)) <> 2 then
    raise exception 'Profile trigger did not create both test profiles';
  end if;
  if (select count(*) from public.user_progress where user_id in (current_setting('sql_detective.test_a')::uuid, current_setting('sql_detective.test_b')::uuid)) <> 2 then
    raise exception 'Progress trigger did not create both test progress rows';
  end if;
end $$;

insert into public.case_progress (user_id, case_id)
values
  (current_setting('sql_detective.test_a')::uuid, 'silent-platform'),
  (current_setting('sql_detective.test_b')::uuid, 'harbor');

-- Simulate account A's JWT under the authenticated role.
select set_config('request.jwt.claim.sub', current_setting('sql_detective.test_a'), true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.profiles) <> 1 or
     (select count(*) from public.profiles where id = auth.uid()) <> 1 then
    raise exception 'Account A profile isolation failed';
  end if;
  if (select count(*) from public.user_progress) <> 1 or
     (select count(*) from public.case_progress) <> 1 then
    raise exception 'Account A progress isolation failed';
  end if;
  begin
    update public.user_progress set xp = 999999 where user_id = auth.uid();
    raise exception 'Account A could directly change XP';
  exception when insufficient_privilege then
    null; -- Expected: only the reward functions may change XP.
  end;
end $$;

-- Simulate account B's JWT and repeat the isolation checks.
reset role;
select set_config('request.jwt.claim.sub', current_setting('sql_detective.test_b'), true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.profiles) <> 1 or
     (select count(*) from public.profiles where id = auth.uid()) <> 1 then
    raise exception 'Account B profile isolation failed';
  end if;
  if (select count(*) from public.user_progress) <> 1 or
     (select count(*) from public.case_progress) <> 1 then
    raise exception 'Account B progress isolation failed';
  end if;
  if exists (select 1 from public.case_progress where case_id = 'silent-platform') then
    raise exception 'Account B can see account A case';
  end if;
end $$;
reset role;

rollback;
select 'PASS: two-account RLS isolation and direct XP write denial' as result;

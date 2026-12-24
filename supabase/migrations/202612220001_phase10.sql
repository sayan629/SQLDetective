-- SQL Detective Phase 10. Apply in a Supabase project after reviewing docs/DATABASE_SETUP.md.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Detective' check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.user_progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  rank text not null default 'Rookie Detective',
  cases_completed integer not null default 0 check (cases_completed >= 0),
  updated_at timestamptz not null default now()
);
create table public.case_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  case_id text not null,
  status text not null default 'in-progress' check (status in ('in-progress','completed')),
  score integer check (score between 0 and 1000),
  xp_earned integer not null default 0 check (xp_earned >= 0),
  sql_attempts integer not null default 0 check (sql_attempts >= 0),
  validation_attempts integer not null default 0 check (validation_attempts >= 0),
  hint_count integer not null default 0 check (hint_count >= 0),
  objective_points integer check (objective_points between 0 and 600),
  hint_points integer check (hint_points between 0 and 150),
  query_points integer check (query_points between 0 and 150),
  completion_points integer check (completion_points between 0 and 100),
  completion_hints_used integer,
  completion_sql_attempts integer,
  completion_validation_attempts integer,
  completion_objectives integer,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, case_id)
);
create table public.objective_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  case_id text not null,
  objective_id text not null,
  status text not null default 'available' check (status in ('available','completed')),
  hints_revealed integer not null default 0 check (hints_revealed between 0 and 3),
  validation_attempts integer not null default 0 check (validation_attempts >= 0),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, case_id, objective_id),
  foreign key (user_id, case_id) references public.case_progress(user_id, case_id) on delete cascade
);
create table public.achievements (
  id text primary key,
  name text not null,
  description text not null,
  icon text not null,
  rarity text not null check (rarity in ('common','uncommon','rare','legendary')),
  created_at timestamptz not null default now()
);
create table public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id text not null references public.achievements(id),
  case_id text,
  unlocked_at timestamptz not null default now(),
  unique (user_id, achievement_id),
  foreign key (user_id, case_id) references public.case_progress(user_id, case_id) on delete cascade
);
create table public.investigation_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  case_id text not null,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  completed_at timestamptz,
  sql_attempts integer not null default 0 check (sql_attempts >= 0),
  validation_attempts integer not null default 0 check (validation_attempts >= 0),
  hints_used integer not null default 0 check (hints_used >= 0),
  score integer check (score between 0 and 1000),
  xp_earned integer not null default 0 check (xp_earned >= 0),
  foreign key (user_id, case_id) references public.case_progress(user_id, case_id) on delete cascade
);
-- Fingerprints only: player SQL text never enters PostgreSQL.
create table public.investigation_queries (
  user_id uuid not null references public.profiles(id) on delete cascade,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  has_join boolean not null default false,
  first_seen_at timestamptz not null default now(),
  primary key (user_id, fingerprint)
);
create table private.objective_rules (
  case_id text not null,
  objective_id text primary key,
  expected_columns jsonb not null,
  expected_rows jsonb not null,
  prerequisites text[] not null default '{}',
  mandatory boolean not null default true
);
alter table public.objective_progress add constraint objective_progress_rule_fk foreign key (objective_id) references private.objective_rules(objective_id);

create index case_progress_user_status_idx on public.case_progress(user_id, status);
create index objective_progress_user_case_idx on public.objective_progress(user_id, case_id);
create index user_achievements_user_idx on public.user_achievements(user_id);
create index investigation_sessions_user_started_idx on public.investigation_sessions(user_id, started_at desc);
create unique index investigation_sessions_one_active_idx on public.investigation_sessions(user_id, case_id) where completed_at is null;

insert into public.achievements (id,name,description,icon,rarity) values
  ('first-discovery','First Discovery','Complete your first investigation objective.','search','common'),
  ('first-case-solved','First Case Solved','Complete your first case investigation.','folder-check','common'),
  ('no-hints-needed','No Hints Needed','Complete a case without revealing a hint.','lightbulb-off','uncommon'),
  ('sql-explorer','SQL Explorer','Run ten distinct successful queries.','database','uncommon'),
  ('join-specialist','JOIN Specialist','Run three distinct successful JOIN queries.','git-merge','uncommon'),
  ('evidence-collector','Evidence Collector','Discover six evidence sets across investigations.','archive','rare'),
  ('perfect-investigation','Perfect Investigation','Earn 1,000 points on a case.','badge-check','rare'),
  ('master-investigator','Master Investigator','Complete both playable cases.','trophy','legendary');

insert into private.objective_rules (case_id,objective_id,expected_columns,expected_rows,prerequisites) values
  ('silent-platform','silent-office-access','[{"name":"name","kind":"text"},{"name":"visits","kind":"number"}]','[["Iris Chen",2]]','{}'),
  ('silent-platform','silent-office-evidence','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Unmarked tea cup","Iris Chen"],["Altered shift sheet","Owen Marsh"]]','{silent-office-access}'),
  ('silent-platform','silent-signal-trail','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Signal override","Caleb Moss"]]','{silent-office-evidence}'),
  ('harbor','harbor-pier-access','[{"name":"name","kind":"text"}]','[["Mara Flint"]]','{}'),
  ('harbor','harbor-cargo-trail','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Broken seal","Mara Flint"],["Shift ledger","Theo Banks"]]','{harbor-pier-access}'),
  ('harbor','harbor-gate-record','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Gate camera still","Nell Avery"]]','{harbor-cargo-trail}');

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,display_name) values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'full_name'),80),''),'Detective')) on conflict (id) do nothing;
  insert into public.user_progress(user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
revoke all on function public.handle_new_user() from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.user_progress enable row level security;
alter table public.case_progress enable row level security;
alter table public.objective_progress enable row level security;
alter table public.user_achievements enable row level security;
alter table public.investigation_sessions enable row level security;
alter table public.investigation_queries enable row level security;

create policy profiles_read_own on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profiles_update_name_own on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy user_progress_read_own on public.user_progress for select to authenticated using ((select auth.uid()) = user_id);
create policy case_progress_read_own on public.case_progress for select to authenticated using ((select auth.uid()) = user_id);
create policy objective_progress_read_own on public.objective_progress for select to authenticated using ((select auth.uid()) = user_id);
create policy user_achievements_read_own on public.user_achievements for select to authenticated using ((select auth.uid()) = user_id);
create policy investigation_sessions_read_own on public.investigation_sessions for select to authenticated using ((select auth.uid()) = user_id);
create policy investigation_queries_read_own on public.investigation_queries for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.profiles, public.user_progress, public.case_progress, public.objective_progress, public.achievements, public.user_achievements, public.investigation_sessions, public.investigation_queries from anon, authenticated;
grant select on public.profiles, public.user_progress, public.case_progress, public.objective_progress, public.achievements, public.user_achievements, public.investigation_sessions, public.investigation_queries to authenticated;
grant update(display_name) on public.profiles to authenticated;

create function private.rank_for_level(p_level integer) returns text language sql immutable set search_path = '' as $$
  select case when p_level <= 5 then 'Rookie Detective' when p_level <= 10 then 'Junior Investigator'
    when p_level <= 20 then 'Senior Detective' when p_level <= 35 then 'Special Investigator'
    when p_level <= 50 then 'Master Detective' else 'Legendary Detective' end;
$$;

create function private.ensure_case_session(p_user uuid, p_case text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_session uuid;
begin
  if not exists (select 1 from private.objective_rules where case_id=p_case) then raise exception 'Unknown investigation case'; end if;
  insert into public.case_progress(user_id,case_id) values (p_user,p_case) on conflict (user_id,case_id) do nothing;
  if exists (select 1 from public.case_progress where user_id=p_user and case_id=p_case and status='completed') then return null; end if;
  insert into public.investigation_sessions(user_id,case_id) values (p_user,p_case)
    on conflict (user_id,case_id) where completed_at is null do update set last_activity_at=now()
    returning id into v_session;
  return v_session;
end; $$;

create function private.refresh_achievements(p_user uuid,p_case text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.objective_progress where user_id=p_user and status='completed') then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'first-discovery',p_case) on conflict do nothing;
  end if;
  if exists(select 1 from public.case_progress where user_id=p_user and status='completed') then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'first-case-solved',p_case) on conflict do nothing;
  end if;
  if exists(select 1 from public.case_progress where user_id=p_user and status='completed' and hint_count=0) then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'no-hints-needed',p_case) on conflict do nothing;
  end if;
  if (select count(*) from public.investigation_queries where user_id=p_user) >= 10 then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'sql-explorer',p_case) on conflict do nothing;
  end if;
  if (select count(*) from public.investigation_queries where user_id=p_user and has_join) >= 3 then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'join-specialist',p_case) on conflict do nothing;
  end if;
  if (select count(*) from public.objective_progress where user_id=p_user and status='completed') >= 6 then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'evidence-collector',p_case) on conflict do nothing;
  end if;
  if exists(select 1 from public.case_progress where user_id=p_user and score=1000) then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'perfect-investigation',p_case) on conflict do nothing;
  end if;
  if (select count(*) from public.case_progress where user_id=p_user and status='completed') >= 2 then
    insert into public.user_achievements(user_id,achievement_id,case_id) values(p_user,'master-investigator',p_case) on conflict do nothing;
  end if;
end; $$;

-- This compares structured results, with column mapping, type families, and duplicate-aware row counts.
create function private.check_result(p_columns jsonb,p_rows jsonb,p_expected_columns jsonb,p_expected_rows jsonb,p_truncated boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare v_indexes integer[] := '{}'; v_col jsonb; v_actual_col jsonb; v_kind text; v_type text; v_index integer; v_row jsonb; v_mapped jsonb; v_actual jsonb := '[]'::jsonb; v_position integer;
begin
  if p_truncated or jsonb_typeof(p_columns) <> 'array' or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_columns) <> jsonb_array_length(p_expected_columns) or jsonb_array_length(p_rows) > 500 then return 'incorrect'; end if;
  for v_col in select value from jsonb_array_elements(p_expected_columns) loop
    select ordinality - 1, value into v_index, v_actual_col from jsonb_array_elements(p_columns) with ordinality where lower(value->>'name')=lower(v_col->>'name') limit 1;
    if v_index is null or v_index = any(v_indexes) then return 'incorrect'; end if;
    v_kind := v_col->>'kind'; v_type := lower(v_actual_col->>'type');
    if (v_kind='number' and v_type !~ '(int|float|double|decimal|numeric)') or (v_kind='text' and v_type !~ '(utf8|string|varchar|char|text)') then return 'incorrect'; end if;
    v_indexes := array_append(v_indexes,v_index);
    v_index := null;
  end loop;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'array' or jsonb_array_length(v_row) <> array_length(v_indexes,1) then return 'incorrect'; end if;
    v_mapped := '[]'::jsonb;
    foreach v_position in array v_indexes loop v_mapped := v_mapped || jsonb_build_array(v_row->v_position); end loop;
    v_actual := v_actual || jsonb_build_array(v_mapped);
  end loop;
  if jsonb_array_length(v_actual)=0 and jsonb_array_length(p_expected_rows)>0 then return 'empty'; end if;
  if exists (
    select 1 from (select value,count(*) as n from jsonb_array_elements(v_actual) group by value) a
    left join (select value,count(*) as n from jsonb_array_elements(p_expected_rows) group by value) e on e.value=a.value
    where a.n > coalesce(e.n,0)
  ) then return 'incorrect'; end if;
  if jsonb_array_length(v_actual) < jsonb_array_length(p_expected_rows) then return 'incomplete'; end if;
  return 'correct';
end; $$;

create function public.record_query_attempt(p_case_id text,p_fingerprint text,p_success boolean,p_join boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_session uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'Invalid query fingerprint'; end if;
  perform 1 from public.user_progress where user_id=v_user for update;
  v_session := private.ensure_case_session(v_user,p_case_id);
  if v_session is null then return; end if;
  update public.case_progress set sql_attempts=sql_attempts+1 where user_id=v_user and case_id=p_case_id;
  update public.investigation_sessions set sql_attempts=sql_attempts+1,last_activity_at=now() where id=v_session;
  if p_success then
    insert into public.investigation_queries(user_id,fingerprint,has_join) values(v_user,p_fingerprint,p_join) on conflict do nothing;
    perform private.refresh_achievements(v_user,p_case_id);
  end if;
end; $$;

create function public.reveal_objective_hint(p_case_id text,p_objective_id text,p_hint_id text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_rule private.objective_rules%rowtype; v_session uuid; v_current integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform 1 from public.user_progress where user_id=v_user for update;
  select * into v_rule from private.objective_rules where case_id=p_case_id and objective_id=p_objective_id;
  if not found then raise exception 'Unknown objective'; end if;
  if exists (select 1 from unnest(v_rule.prerequisites) prerequisite where not exists (select 1 from public.objective_progress where user_id=v_user and objective_id=prerequisite and status='completed')) then raise exception 'Objective locked'; end if;
  v_session := private.ensure_case_session(v_user,p_case_id);
  if v_session is null then raise exception 'Investigation already completed'; end if;
  insert into public.objective_progress(user_id,case_id,objective_id) values(v_user,p_case_id,p_objective_id) on conflict do nothing;
  select hints_revealed into v_current from public.objective_progress where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id for update;
  if v_current >= 3 or p_hint_id <> p_objective_id || '-hint-' || (v_current+1)::text then raise exception 'Hint must be revealed in order'; end if;
  update public.objective_progress set hints_revealed=hints_revealed+1 where user_id=v_user and objective_id=p_objective_id;
  update public.case_progress set hint_count=hint_count+1 where user_id=v_user and case_id=p_case_id;
  update public.investigation_sessions set hints_used=hints_used+1,last_activity_at=now() where id=v_session;
  return v_current+1;
end; $$;

create function public.submit_objective_result(p_case_id text,p_objective_id text,p_columns jsonb,p_rows jsonb,p_truncated boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_rule private.objective_rules%rowtype; v_session uuid; v_status text; v_hints integer; v_attempts integer; v_outcome text; v_xp integer; v_completed integer; v_required integer; v_total_hints integer; v_checks integer; v_score integer; v_case_xp integer := 0; v_level integer; v_total_xp integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform 1 from public.user_progress where user_id=v_user for update;
  select * into v_rule from private.objective_rules where case_id=p_case_id and objective_id=p_objective_id;
  if not found then raise exception 'Unknown objective'; end if;
  if exists (select 1 from unnest(v_rule.prerequisites) prerequisite where not exists (select 1 from public.objective_progress where user_id=v_user and objective_id=prerequisite and status='completed')) then return jsonb_build_object('outcome','locked'); end if;
  v_session := private.ensure_case_session(v_user,p_case_id);
  if v_session is null then return jsonb_build_object('outcome','already-completed'); end if;
  insert into public.objective_progress(user_id,case_id,objective_id) values(v_user,p_case_id,p_objective_id) on conflict do nothing;
  select status,hints_revealed,validation_attempts into v_status,v_hints,v_attempts from public.objective_progress where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id for update;
  if v_status='completed' then return jsonb_build_object('outcome','already-completed'); end if;
  v_outcome := private.check_result(p_columns,p_rows,v_rule.expected_columns,v_rule.expected_rows,p_truncated);
  v_attempts := v_attempts+1;
  update public.objective_progress set validation_attempts=v_attempts where user_id=v_user and objective_id=p_objective_id;
  update public.case_progress set validation_attempts=validation_attempts+1 where user_id=v_user and case_id=p_case_id;
  update public.investigation_sessions set validation_attempts=validation_attempts+1,last_activity_at=now() where id=v_session;
  if v_outcome <> 'correct' then return jsonb_build_object('outcome',v_outcome); end if;
  v_xp := 100 + case when v_hints=0 then 25 else 0 end + case when v_attempts<=2 then 20 else 0 end + case when v_attempts=1 then 20 else 0 end;
  update public.objective_progress set status='completed',xp_awarded=v_xp,completed_at=now() where user_id=v_user and objective_id=p_objective_id;
  select count(*) into v_required from private.objective_rules where case_id=p_case_id and mandatory;
  select count(*) into v_completed from public.objective_progress op join private.objective_rules r on r.objective_id=op.objective_id where op.user_id=v_user and op.case_id=p_case_id and op.status='completed' and r.mandatory;
  if v_required>0 and v_completed=v_required and exists(select 1 from public.case_progress where user_id=v_user and case_id=p_case_id and status<>'completed') then
    select hint_count,validation_attempts into v_total_hints,v_checks from public.case_progress where user_id=v_user and case_id=p_case_id;
    v_score := 600 + greatest(60,150-10*v_total_hints) + greatest(90,150-10*greatest(0,v_checks-2*v_required)) + 100;
    v_case_xp := 200;
    update public.case_progress set status='completed',score=v_score,completed_at=now(),xp_earned=(select coalesce(sum(xp_awarded),0) from public.objective_progress where user_id=v_user and case_id=p_case_id)+v_case_xp,
      objective_points=600,hint_points=greatest(60,150-10*v_total_hints),query_points=greatest(90,150-10*greatest(0,v_checks-2*v_required)),completion_points=100,
      completion_hints_used=v_total_hints,completion_sql_attempts=sql_attempts,completion_validation_attempts=v_checks,completion_objectives=v_completed
      where user_id=v_user and case_id=p_case_id;
    update public.investigation_sessions set completed_at=now(),score=v_score,xp_earned=(select xp_earned from public.case_progress where user_id=v_user and case_id=p_case_id) where id=v_session;
  else
    update public.case_progress set xp_earned=xp_earned+v_xp where user_id=v_user and case_id=p_case_id;
  end if;
  select xp+v_xp+v_case_xp into v_total_xp from public.user_progress where user_id=v_user;
  v_level := floor(v_total_xp/250.0)::integer+1;
  update public.user_progress set xp=v_total_xp,level=v_level,rank=private.rank_for_level(v_level),cases_completed=cases_completed+case when v_case_xp>0 then 1 else 0 end,updated_at=now() where user_id=v_user;
  perform private.refresh_achievements(v_user,p_case_id);
  return jsonb_build_object('outcome',case when v_case_xp>0 then 'case-solved' else 'correct' end,'xp_awarded',v_xp+v_case_xp,'score',v_score);
end; $$;

revoke all on function public.record_query_attempt(text,text,boolean,boolean), public.reveal_objective_hint(text,text,text), public.submit_objective_result(text,text,jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.record_query_attempt(text,text,boolean,boolean), public.reveal_objective_hint(text,text,text), public.submit_objective_result(text,text,jsonb,jsonb,boolean) to authenticated;

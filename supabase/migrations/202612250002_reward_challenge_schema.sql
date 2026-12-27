-- Phase 14 Step 2B.1 only. No legacy reward paths are changed here.
begin;

-- Built-in case IDs use v1. Managed case IDs contain the immutable version UUID.
-- The existing objective_rules primary key makes objective IDs globally unique.
alter table private.objective_rules
  add constraint objective_rules_case_objective_unique unique (case_id, objective_id);

create table private.reward_case_versions (
  case_id text not null,
  case_version text not null,
  primary key (case_id, case_version),
  check (length(case_id) between 1 and 100),
  check (length(case_version) between 1 and 64)
);

create table private.reward_objectives (
  case_id text not null,
  case_version text not null,
  objective_id text primary key,
  join_designated boolean not null default false,
  designation_updated_at timestamptz,
  designation_updated_by uuid references auth.users(id) on delete set null,
  unique (case_id, case_version, objective_id),
  foreign key (case_id, case_version)
    references private.reward_case_versions(case_id, case_version),
  foreign key (case_id, objective_id)
    references private.objective_rules(case_id, objective_id) on delete cascade
);

-- Register trusted rules when a case is published. Existing managed publication
-- inserts its version before its objective rules.
create function private.register_reward_objective(p_case_id text, p_objective_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_version text;
begin
  if p_case_id like 'managed-%' then
    if p_case_id !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid managed case ID';
    end if;
    v_version := substring(p_case_id from 9);
    if not exists (
      select 1 from public.managed_case_versions v,
        lateral jsonb_array_elements(v.document->'objectives') o
      where v.id = v_version::uuid
        and p_objective_id = p_case_id || '-' || (o->>'id')
    ) then raise exception 'Managed objective version mismatch'; end if;
  else
    v_version := 'v1';
  end if;
  insert into private.reward_case_versions(case_id, case_version)
    values (p_case_id, v_version) on conflict do nothing;
  insert into private.reward_objectives(case_id, case_version, objective_id)
    values (p_case_id, v_version, p_objective_id);
end;
$$;
revoke all on function private.register_reward_objective(text,text) from public, anon, authenticated;

create function private.on_reward_objective_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.register_reward_objective(new.case_id, new.objective_id);
  return new;
end;
$$;
revoke all on function private.on_reward_objective_insert() from public, anon, authenticated;

-- Register existing rules without changing progress, XP or achievements.
do $$
declare r record;
begin
  for r in select * from private.objective_rules loop
    perform private.register_reward_objective(r.case_id, r.objective_id);
  end loop;
end;
$$;

create trigger register_reward_objective
  after insert on private.objective_rules
  for each row execute function private.on_reward_objective_insert();

-- These built-in objectives explicitly ask for relationships between tables.
-- A designation describes the objective, not the SQL a player actually ran.
update private.reward_objectives set join_designated = true, designation_updated_at = now()
where objective_id in ('silent-office-evidence', 'silent-signal-trail',
  'harbor-pier-access', 'harbor-cargo-trail', 'harbor-gate-record');

-- Managed objectives default to false. Only an authenticated case administrator
-- may designate an objective through this narrow RPC.
create function public.set_objective_join_designation(
  p_case_id text, p_case_version text, p_objective_id text, p_designated boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_case_admin() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  if p_designated is null then raise exception 'Designation required' using errcode = '22023'; end if;
  update private.reward_objectives
    set join_designated = p_designated, designation_updated_at = now(),
        designation_updated_by = auth.uid()
    where case_id = p_case_id and case_version = p_case_version and objective_id = p_objective_id;
  if not found then raise exception 'Unknown objective' using errcode = '22023'; end if;
end;
$$;
revoke all on function public.set_objective_join_designation(text,text,text,boolean)
  from public, anon, authenticated;
revoke execute on function public.set_objective_join_designation(text,text,text,boolean) from service_role;
grant execute on function public.set_objective_join_designation(text,text,text,boolean)
  to authenticated;

create table private.objective_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  case_id text not null,
  case_version text not null,
  objective_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  foreign key (case_id, case_version, objective_id)
    references private.reward_objectives(case_id, case_version, objective_id),
  check (expires_at > created_at and expires_at <= created_at + interval '15 minutes'),
  check (consumed_at is null or (consumed_at >= created_at and consumed_at < expires_at))
);
create index objective_challenges_user_objective_idx
  on private.objective_challenges(user_id, objective_id, expires_at);

create table private.reward_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  case_id text not null,
  case_version text not null,
  objective_id text,
  reward_type text not null,
  xp_awarded integer not null,
  created_at timestamptz not null default now(),
  foreign key (case_id, case_version)
    references private.reward_case_versions(case_id, case_version),
  foreign key (case_id, case_version, objective_id)
    references private.reward_objectives(case_id, case_version, objective_id),
  check (
    (reward_type = 'objective' and objective_id is not null and xp_awarded between 0 and 165)
    or (reward_type = 'case-completion' and objective_id is null and xp_awarded = 200)
  ),
  -- NULL objective IDs represent case-completion events.
  unique nulls not distinct (user_id, case_id, case_version, objective_id, reward_type)
);
create index reward_events_user_type_idx on private.reward_events(user_id, reward_type);

-- Lock before checking the clock so a blocked request cannot consume an
-- expired challenge after the lock becomes available.
-- Only a future trusted verification function may call this helper. It grants
-- no XP and must be called in the same transaction as reward issuance.
create function private.consume_objective_challenge(
  p_challenge uuid, p_case_id text, p_case_version text, p_objective_id text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_now timestamptz;
begin
  if v_user is null then return false; end if;
  perform 1 from private.objective_challenges
  where id = p_challenge and user_id = v_user and case_id = p_case_id
    and case_version = p_case_version and objective_id = p_objective_id
  for update;
  if not found then return false; end if;
  v_now := clock_timestamp();
  update private.objective_challenges set consumed_at = v_now
  where id = p_challenge and user_id = v_user and case_id = p_case_id
    and case_version = p_case_version and objective_id = p_objective_id
    and consumed_at is null and created_at <= v_now and expires_at > v_now;
  return found;
end;
$$;
revoke all on function private.consume_objective_challenge(uuid,text,text,text)
  from public, anon, authenticated;

alter table private.reward_case_versions enable row level security;
alter table private.reward_objectives enable row level security;
alter table private.objective_challenges enable row level security;
alter table private.reward_events enable row level security;
revoke all on private.reward_case_versions, private.reward_objectives,
  private.objective_challenges, private.reward_events from public, anon, authenticated;

-- No player policies or direct grants. Historical progress and legacy reward
-- functions are intentionally untouched in this schema-only stage.
commit;

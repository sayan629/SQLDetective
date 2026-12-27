-- Stage 8B: bound authenticated telemetry writes. All credits are microseconds
-- of refill time. One short token costs 1s; one sustained token costs 12s.
begin;

create table private.query_telemetry_limits (
  user_id uuid primary key references public.user_progress(user_id) on delete cascade,
  short_credit bigint not null check (short_credit between 0 and 30000000),
  long_credit bigint not null check (long_credit between 0 and 3600000000),
  last_refill_at timestamptz not null
);

alter table private.query_telemetry_limits owner to postgres;
alter table private.query_telemetry_limits enable row level security;
revoke all on private.query_telemetry_limits from public, anon, authenticated, service_role;

create or replace function public.record_query_attempt(
  p_case_id text, p_fingerprint text, p_success boolean, p_join boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
  v_now timestamptz;
  v_last timestamptz;
  v_short bigint := 30000000;
  v_long bigint := 3600000000;
  v_elapsed bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_case_id is null or length(p_case_id) not between 1 and 100
    or p_fingerprint is null or length(p_fingerprint) <> 64
    or p_fingerprint !~ '^[0-9a-f]{64}$'
    or p_success is null or p_join is null then
    raise exception 'Invalid telemetry payload' using errcode = '22023';
  end if;

  -- Use the same first lock as rewards and account deletion. Telemetry must
  -- never wait behind a reward transaction or hold a separate global lock.
  begin
    perform 1 from public.user_progress where user_id = v_user for update nowait;
  exception when lock_not_available then
    raise exception 'Telemetry temporarily unavailable' using errcode = 'PT429';
  end;
  if not found then
    raise exception 'Progress unavailable' using errcode = '42501';
  end if;

  v_now := clock_timestamp();
  select short_credit, long_credit, last_refill_at
    into v_short, v_long, v_last
    from private.query_telemetry_limits where user_id = v_user;
  if found then
    -- Clamp elapsed time before converting to bigint. A backward clock
    -- neither grants credit nor moves the saved timestamp backward.
    v_elapsed := greatest(0, least(3600000000::numeric,
      floor(extract(epoch from (v_now - v_last)) * 1000000)))::bigint;
    v_short := least(30000000::bigint, v_short + v_elapsed);
    v_long := least(3600000000::bigint, v_long + v_elapsed);
    v_now := greatest(v_now, v_last);
  else
    v_short := 30000000;
    v_long := 3600000000;
  end if;
  if v_short < 1000000 or v_long < 12000000 then
    raise exception 'Telemetry rate limit exceeded' using errcode = 'PT429';
  end if;

  -- This helper retains the existing case and completed-session checks.
  -- No credit is spent for an unavailable or already completed session.
  v_session := private.ensure_case_session(v_user, p_case_id);
  if v_session is null then return; end if;

  insert into private.query_telemetry_limits(user_id, short_credit, long_credit, last_refill_at)
    values (v_user, v_short - 1000000, v_long - 12000000, v_now)
    on conflict (user_id) do update set
      short_credit = excluded.short_credit, long_credit = excluded.long_credit,
      last_refill_at = excluded.last_refill_at;
  update public.case_progress set sql_attempts = sql_attempts + 1
    where user_id = v_user and case_id = p_case_id;
  update public.investigation_sessions set sql_attempts = sql_attempts + 1, last_activity_at = now()
    where id = v_session;
  if p_success then
    insert into public.investigation_queries(user_id, fingerprint, has_join)
      values (v_user, p_fingerprint, p_join) on conflict do nothing;
  end if;
end;
$$;

alter function public.record_query_attempt(text,text,boolean,boolean) owner to postgres;
revoke all on function public.record_query_attempt(text,text,boolean,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.record_query_attempt(text,text,boolean,boolean) to authenticated;

commit;

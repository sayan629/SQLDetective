-- Phase 14 Step 2B.2. Issuance only. The legacy reward RPC remains unchanged.
begin;

create function public.issue_objective_challenge(
  p_case_id text, p_case_version text, p_objective_id text
) returns table(challenge_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_rule private.objective_rules%rowtype;
  v_now timestamptz;
  v_id uuid;
  v_expiry timestamptz;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_case_id is null or p_case_version is null or p_objective_id is null
    or length(p_case_id) not between 1 and 100
    or length(p_case_version) not between 1 and 64
    or length(p_objective_id) not between 1 and 200 then
    raise exception 'Objective unavailable' using errcode = '22023';
  end if;

  -- Serialize issuance with other requests for this player and with progress
  -- updates. Reuse an active challenge rather than creating one per retry.
  perform 1 from public.user_progress where user_id = v_user for update;
  if not found then raise exception 'Objective unavailable' using errcode = '42501'; end if;

  if p_case_id like 'managed-%' then
    if p_case_id !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or p_case_version <> substring(p_case_id from 9) then
      raise exception 'Objective unavailable' using errcode = '22023';
    end if;
    -- Hold the publication state stable until issuance commits.
    perform 1 from public.managed_cases c
      join public.managed_case_versions v on v.id = c.published_version and v.case_id = c.id
      where c.status = 'published' and v.id::text = p_case_version
      for share of c;
    if not found then raise exception 'Objective unavailable' using errcode = '42501'; end if;
  elsif p_case_id not in ('silent-platform', 'harbor') or p_case_version <> 'v1' then
    raise exception 'Objective unavailable' using errcode = '22023';
  end if;

  select r.* into v_rule from private.objective_rules r
    join private.reward_objectives o on o.objective_id = r.objective_id
      and o.case_id = r.case_id
    where r.case_id = p_case_id and r.objective_id = p_objective_id
      and o.case_version = p_case_version;
  if not found then raise exception 'Objective unavailable' using errcode = '42501'; end if;
  if exists (select 1 from public.case_progress
      where user_id = v_user and case_id = p_case_id and status = 'completed')
    or exists (select 1 from public.objective_progress
      where user_id = v_user and case_id = p_case_id
        and objective_id = p_objective_id and status = 'completed')
    or exists (select 1 from unnest(v_rule.prerequisites) as prerequisite(id)
      where not exists (select 1 from public.objective_progress p
        where p.user_id = v_user and p.case_id = p_case_id
          and p.objective_id = prerequisite.id and p.status = 'completed')) then
    raise exception 'Objective unavailable' using errcode = '42501';
  end if;

  v_now := clock_timestamp();
  select c.id, c.expires_at into v_id, v_expiry
    from private.objective_challenges c
    where c.user_id = v_user and c.case_id = p_case_id
      and c.case_version = p_case_version and c.objective_id = p_objective_id
      and c.consumed_at is null and c.expires_at > v_now and c.created_at <= v_now
    order by c.created_at desc limit 1;
  if not found then
    v_id := gen_random_uuid();
    v_expiry := v_now + interval '10 minutes';
    insert into private.objective_challenges(id,user_id,case_id,case_version,objective_id,created_at,expires_at)
      values(v_id,v_user,p_case_id,p_case_version,p_objective_id,v_now,v_expiry);
  end if;
  return query select v_id, v_expiry;
end;
$$;

revoke all on function public.issue_objective_challenge(text,text,text) from public, anon, authenticated;
revoke execute on function public.issue_objective_challenge(text,text,text) from service_role;
grant execute on function public.issue_objective_challenge(text,text,text) to authenticated;
commit;

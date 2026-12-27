-- Phase 14 Step 2A. Apply after the five existing migrations.
-- Existing version documents remain intact for administrators and validation.
begin;

create function private.player_case_document(d jsonb)
returns jsonb language sql immutable strict set search_path = '' as $$
  select jsonb_build_object(
    'title', d->'title', 'description', d->'description',
    'briefing', d->'briefing', 'difficulty', d->'difficulty',
    'minutes', d->'minutes', 'cover', d->'cover',
    'victim', jsonb_build_object('name', d->'victim'->'name',
      'occupation', d->'victim'->'occupation', 'cause', d->'victim'->'cause'),
    'incident', jsonb_build_object('location', d->'incident'->'location',
      'date', d->'incident'->'date'),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', t->'name', 'rows', t->'rows',
        'columns', coalesce((select jsonb_agg(jsonb_build_object(
          'name', c->'name', 'type', c->'type') order by n)
          from jsonb_array_elements(t->'columns') with ordinality as col(c,n)), '[]'::jsonb),
        'references', coalesce((select jsonb_agg(jsonb_build_object(
          'column', r->'column', 'table', r->'table', 'target', r->'target') order by n)
          from jsonb_array_elements(t->'references') with ordinality as ref(r,n)), '[]'::jsonb)
      ) order by pos)
      from jsonb_array_elements(d->'tables') with ordinality as tbl(t,pos)
    ), '[]'::jsonb),
    'objectives', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o->'id', 'title', o->'title', 'description', o->'description',
        'instructions', o->'instructions', 'requires', o->'requires',
        'hints', coalesce((select jsonb_agg(jsonb_build_object('level', h->'level') order by n)
          from jsonb_array_elements(o->'hints') with ordinality as hint(h,n)), '[]'::jsonb)
      ) order by pos)
      from jsonb_array_elements(d->'objectives') with ordinality as obj(o,pos)
    ), '[]'::jsonb)
  );
$$;
revoke all on function private.player_case_document(jsonb) from public, anon, authenticated;

create or replace function public.published_cases()
returns table(version_id uuid, slug text, document jsonb)
language sql stable security definer set search_path = '' as $$
  select v.id, c.slug, private.player_case_document(v.document)
  from public.managed_cases c
  join public.managed_case_versions v on v.id = c.published_version and v.case_id = c.id
  where c.status = 'published';
$$;
revoke all on function public.published_cases() from public, anon, authenticated;
grant execute on function public.published_cases() to anon, authenticated;

create or replace function public.managed_case_version(p_version uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.player_case_document(v.document)
  from public.managed_case_versions v
  join public.managed_cases c on c.id = v.case_id
  where v.id = p_version and (
    (c.status = 'published' and c.published_version = v.id) or
    (auth.uid() is not null and exists (
      select 1 from public.case_progress p
      where p.user_id = auth.uid() and p.case_id = 'managed-' || v.id::text
    ))
  );
$$;
revoke all on function public.managed_case_version(uuid) from public, anon, authenticated;
grant execute on function public.managed_case_version(uuid) to anon, authenticated;

-- Return only a hint already revealed by this authenticated player's own RPC.
create function public.revealed_managed_hint(
  p_case_id text, p_objective_id text, p_hint_id text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_version uuid;
  v_document jsonb;
  v_objective jsonb;
  v_hint jsonb;
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_case_id is null or p_case_id !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or p_objective_id is null or p_hint_id is null then
    raise exception 'Invalid hint request' using errcode = '22023';
  end if;
  v_version := substring(p_case_id from 9)::uuid;
  select v.document into v_document
  from public.managed_case_versions v
  where v.id = v_version and exists (
    select 1 from public.case_progress p where p.user_id = v_user and p.case_id = p_case_id
  );
  if not found then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  select op.hints_revealed into v_count from public.objective_progress op
  where op.user_id = v_user and op.case_id = p_case_id and op.objective_id = p_objective_id;
  if not found then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  select o into v_objective from jsonb_array_elements(v_document->'objectives') o
  where p_objective_id = p_case_id || '-' || (o->>'id');
  if not found then raise exception 'Unknown objective' using errcode = '22023'; end if;
  select h into v_hint from jsonb_array_elements(v_objective->'hints') h
  where p_hint_id = p_objective_id || '-hint-' || (h->>'level')
    and (h->>'level')::integer between 1 and v_count;
  if not found then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  return jsonb_build_object('level', v_hint->'level', 'title', v_hint->'title', 'content', v_hint->'content');
end;
$$;
revoke all on function public.revealed_managed_hint(text,text,text) from public, anon, authenticated;
grant execute on function public.revealed_managed_hint(text,text,text) to authenticated;

-- Managed hints are checked against the immutable version used by the player.
-- The per-user lock serializes concurrent reveals and reward/progress updates.
create or replace function public.reveal_objective_hint(p_case_id text,p_objective_id text,p_hint_id text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_rule private.objective_rules%rowtype;
  v_session uuid;
  v_current integer;
  v_document jsonb;
  v_objective jsonb;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_case_id is null or p_objective_id is null or p_hint_id is null then
    raise exception 'Invalid hint request' using errcode = '22023';
  end if;
  perform 1 from public.user_progress where user_id=v_user for update;
  if not found then raise exception 'Progress unavailable'; end if;
  select * into v_rule from private.objective_rules where case_id=p_case_id and objective_id=p_objective_id;
  if not found then raise exception 'Unknown objective'; end if;
  if p_case_id like 'managed-%' then
    if p_case_id !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid case ID' using errcode = '22023';
    end if;
    select v.document into v_document
    from public.managed_case_versions v
    join public.managed_cases c on c.id = v.case_id
    where v.id = substring(p_case_id from 9)::uuid and (
      (c.status = 'published' and c.published_version = v.id) or exists (
        select 1 from public.case_progress p where p.user_id = v_user and p.case_id = p_case_id
      )
    );
    if not found then raise exception 'Case is not available'; end if;
    select o into v_objective from jsonb_array_elements(v_document->'objectives') o
    where p_objective_id = p_case_id || '-' || (o->>'id');
    if not found then raise exception 'Unknown objective'; end if;
    if not exists (
      select 1 from jsonb_array_elements(v_objective->'hints') h
      where h->>'level' in ('1','2','3')
        and p_hint_id = p_objective_id || '-hint-' || (h->>'level')
    ) then
      raise exception 'Hint does not exist for this objective' using errcode = '22023';
    end if;
  end if;
  if exists (select 1 from unnest(v_rule.prerequisites) prerequisite where not exists
    (select 1 from public.objective_progress where user_id=v_user and case_id=p_case_id
      and objective_id=prerequisite and status='completed')) then raise exception 'Objective locked'; end if;
  v_session := private.ensure_case_session(v_user,p_case_id);
  if v_session is null then raise exception 'Investigation already completed'; end if;
  insert into public.objective_progress(user_id,case_id,objective_id)
    values(v_user,p_case_id,p_objective_id) on conflict do nothing;
  select hints_revealed into v_current from public.objective_progress
    where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id for update;
  if v_current is null or v_current >= 3 or p_hint_id is distinct from
    (p_objective_id || '-hint-' || (v_current+1)::text) then raise exception 'Hint must be revealed in order'; end if;
  update public.objective_progress set hints_revealed=hints_revealed+1
    where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id;
  update public.case_progress set hint_count=hint_count+1 where user_id=v_user and case_id=p_case_id;
  update public.investigation_sessions set hints_used=hints_used+1,last_activity_at=now() where id=v_session;
  return v_current+1;
end;
$$;
revoke all on function public.reveal_objective_hint(text,text,text) from public, anon, authenticated;
grant execute on function public.reveal_objective_hint(text,text,text) to authenticated;
commit;

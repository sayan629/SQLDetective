-- Stage 4. Additive projections. Existing player and admin RPCs remain available.
begin;

create function public.published_case_catalog(p_slug text default null)
returns table(version_id uuid, slug text, title text, description text,
  difficulty text, minutes integer, evidence_count integer)
language sql stable security definer set search_path = '' as $$
  select v.id, c.slug, v.document->>'title', v.document->>'description',
    v.document->>'difficulty', (v.document->>'minutes')::integer,
    jsonb_array_length(v.document->'tables')
  from public.managed_cases c
  join public.managed_case_versions v on v.id = c.published_version and v.case_id = c.id
  where c.status = 'published' and (p_slug is null or c.slug = p_slug)
  order by c.updated_at desc, c.id;
$$;
revoke all on function public.published_case_catalog(text) from public, anon, authenticated, service_role;
grant execute on function public.published_case_catalog(text) to anon, authenticated;

-- The access predicate matches managed_case_version, including an existing
-- player's pinned version. No seed rows, objective answers or hint text.
create function public.managed_case_briefing(p_version uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', v.document->'title', 'description', v.document->'description',
    'briefing', v.document->'briefing', 'difficulty', v.document->'difficulty',
    'minutes', v.document->'minutes', 'cover', v.document->'cover',
    'victim', jsonb_build_object('name', v.document->'victim'->'name',
      'occupation', v.document->'victim'->'occupation', 'cause', v.document->'victim'->'cause'),
    'incident', jsonb_build_object('location', v.document->'incident'->'location',
      'date', v.document->'incident'->'date'),
    'objectives', coalesce((select jsonb_agg(o->'title' order by n)
      from jsonb_array_elements(v.document->'objectives') with ordinality as obj(o,n)), '[]'::jsonb),
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('name', t->'name',
      'description', 'Investigation records', 'records', jsonb_array_length(t->'rows')) order by n)
      from jsonb_array_elements(v.document->'tables') with ordinality as tbl(t,n)), '[]'::jsonb)
  )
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
revoke all on function public.managed_case_briefing(uuid) from public, anon, authenticated, service_role;
grant execute on function public.managed_case_briefing(uuid) to anon, authenticated;

-- Admin-only search and pagination. The returned JSON contains no documents.
create function public.admin_case_catalog(
  p_search text default '', p_status text default 'all', p_difficulty text default 'all',
  p_sort text default 'updated', p_page integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.is_case_admin() then raise exception 'Administrator access required.' using errcode = '42501'; end if;
  if p_page < 0 or p_page > 100000 or p_sort not in ('updated','created')
    or p_status not in ('all','draft','published','archived')
    or p_difficulty not in ('all','Beginner','Intermediate','Advanced','Expert')
    or length(coalesce(p_search,'')) > 200 then
    raise exception 'Invalid catalog filters.' using errcode = '22023';
  end if;
  with matching as (
    select c.id, c.slug, c.status, c.published_version, c.created_at, c.updated_at,
      c.document->>'title' as title, c.document->>'description' as description,
      c.document->>'difficulty' as difficulty
    from public.managed_cases c
    where (p_status = 'all' or c.status = p_status)
      and (p_difficulty = 'all' or c.document->>'difficulty' = p_difficulty)
      and strpos(lower(concat_ws(' ', c.slug, c.document->>'title')), lower(coalesce(p_search,''))) > 0
  ), page as (
    select * from matching order by
      case when p_sort = 'created' then created_at else updated_at end desc, id
    limit 10 offset (p_page::bigint * 10)
  )
  select jsonb_build_object('total', (select count(*) from matching), 'items', coalesce((
    select jsonb_agg(to_jsonb(page) order by
      case when p_sort = 'created' then created_at else updated_at end desc, id)
    from page), '[]'::jsonb)) into result;
  return result;
end;
$$;
revoke all on function public.admin_case_catalog(text,text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_case_catalog(text,text,text,text,integer) to authenticated;
commit;

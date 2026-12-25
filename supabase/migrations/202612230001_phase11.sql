-- Public ranking projection. The opaque key is independent of the Auth user ID.
alter table public.profiles add column leaderboard_key uuid not null default gen_random_uuid();
alter table public.profiles add constraint profiles_leaderboard_key_unique unique (leaderboard_key);
revoke update (leaderboard_key) on public.profiles from authenticated;
create index user_progress_leaderboard_idx on public.user_progress (xp desc);

create function public.global_leaderboard(p_search text default '', p_offset integer default 0, p_limit integer default 20)
returns jsonb language sql stable security definer set search_path = '' as $$
  with counts as (
    select user_id, count(*)::integer as completed
    from public.case_progress where status = 'completed' group by user_id
  ), ranked as materialized (
    select p.id as internal_id, p.leaderboard_key as public_key, p.display_name,
      u.xp, u.level, coalesce(c.completed, 0) as completed,
      row_number() over (order by u.xp desc, coalesce(c.completed, 0) desc, p.leaderboard_key) as position
    from public.profiles p join public.user_progress u on u.user_id = p.id
    left join counts c on c.user_id = p.id
  ), filtered as (
    select * from ranked where strpos(lower(display_name), lower(left(coalesce(p_search,''),80))) > 0
  ), page as (
    select * from filtered order by position offset greatest(0,least(coalesce(p_offset,0),1000000000))
    limit greatest(1,least(coalesce(p_limit,20),100))
  ), podium as (
    select * from ranked where position <= 3
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('key',public_key,'name',display_name,'xp',xp,'level',level,'completed',completed,'rank',position,'isCurrent',coalesce(internal_id = auth.uid(), false)) order by position) from page),'[]'::jsonb),
    'podium', coalesce((select jsonb_agg(jsonb_build_object('key',public_key,'name',display_name,'xp',xp,'level',level,'completed',completed,'rank',position,'isCurrent',coalesce(internal_id = auth.uid(), false)) order by position) from podium),'[]'::jsonb),
    'current', (select jsonb_build_object('key',public_key,'name',display_name,'xp',xp,'level',level,'completed',completed,'rank',position,'isCurrent',true) from ranked where coalesce(internal_id = auth.uid(), false))
  );
$$;
revoke all on function public.global_leaderboard(text,integer,integer) from public, anon, authenticated;
grant execute on function public.global_leaderboard(text,integer,integer) to anon, authenticated;


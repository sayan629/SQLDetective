-- The achievement catalog is readable by signed-in detectives.
-- All catalog writes remain restricted to database administrators.
alter table public.achievements enable row level security;
revoke all on public.achievements from anon, authenticated;
grant select on public.achievements to authenticated;
create policy achievements_read_catalog on public.achievements
  for select to authenticated using (true);

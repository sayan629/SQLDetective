create table private.case_admins(user_id uuid primary key references auth.users(id) on delete cascade);
revoke all on private.case_admins from public, anon, authenticated;
create function public.is_case_admin() returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and exists(select 1 from private.case_admins where user_id=auth.uid());
$$;
revoke all on function public.is_case_admin() from public;
grant execute on function public.is_case_admin() to authenticated;

create table public.managed_cases (
 id uuid primary key default gen_random_uuid(),
 slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{2,63}$'),
 document jsonb not null,
 status text not null default 'draft' check(status in ('draft','published','archived')),
 published_version uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.managed_case_versions (
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.managed_cases(id),
 version integer not null,
 document jsonb not null,
 created_at timestamptz not null default now(),
 unique(case_id,version)
);
alter table public.managed_cases add foreign key(published_version) references public.managed_case_versions(id);
create table public.case_admin_audit (
 id uuid primary key default gen_random_uuid(),
 admin_id uuid references auth.users(id) on delete set null,
 case_id uuid not null references public.managed_cases(id),
 action text not null,
 created_at timestamptz not null default now()
);
alter table public.managed_cases enable row level security;
alter table public.managed_case_versions enable row level security;
alter table public.case_admin_audit enable row level security;
revoke all on public.managed_cases,public.managed_case_versions,public.case_admin_audit from anon,authenticated;
grant select on public.managed_cases,public.managed_case_versions,public.case_admin_audit to authenticated;
create policy admin_cases_read on public.managed_cases for select to authenticated using ((select public.is_case_admin()));
create policy admin_versions_read on public.managed_case_versions for select to authenticated using ((select public.is_case_admin()));
create policy admin_audit_read on public.case_admin_audit for select to authenticated using ((select public.is_case_admin()));

-- Publication accepts structured data only. Enforce constraints in the database too,
-- because authenticated callers can invoke RPCs directly.
create function private.validate_case_document(d jsonb) returns void language plpgsql set search_path = '' as $$
declare t jsonb; c jsonb; r jsonb; o jsonb; h jsonb; v jsonb; target_table jsonb; source_index integer; target_index integer; names text[] := '{}'; seen text[] := '{}'; cn text[]; idx integer; n integer; k text;
begin
 if jsonb_typeof(d) is distinct from 'object' or octet_length(d::text)>2000000 then raise exception 'Invalid document'; end if;
 foreach k in array array['title','description','briefing'] loop
  if coalesce(length(trim(d->>k)),0) not between 1 and 10000 then raise exception 'Missing %',k; end if;
 end loop;
 foreach k in array array['name','occupation','cause'] loop
  if coalesce(length(trim(d->'victim'->>k)),0) not between 1 and 10000 then raise exception 'Missing victim %',k; end if;
 end loop;
 foreach k in array array['location','date'] loop
  if coalesce(length(trim(d->'incident'->>k)),0) not between 1 and 10000 then raise exception 'Missing incident %',k; end if;
 end loop;
 if coalesce(d->>'difficulty','') not in ('Beginner','Intermediate','Advanced','Expert') or
 coalesce(d->>'minutes','') !~ '^[0-9]{1,4}$' or (d->>'minutes')::integer not between 1 and 1440 then raise exception 'Invalid difficulty or duration'; end if;
 if coalesce(d->>'cover','') <> '' and (d->>'cover' !~ '^/images/[a-zA-Z0-9_./-]+$' or strpos(d->>'cover','..')>0) then raise exception 'Invalid cover'; end if;
 if jsonb_typeof(d->'tables') is distinct from 'array' or jsonb_array_length(d->'tables') not between 1 and 30 then raise exception 'Provide 1 to 30 tables'; end if;
 for t in select value from jsonb_array_elements(d->'tables') loop
  k := t->>'name';
  if coalesce(k,'') !~ '^[a-z][a-z0-9_]{0,47}$' or k=any(names) then raise exception 'Invalid table name'; end if;
  names := array_append(names,k); cn := '{}';
  if jsonb_typeof(t->'columns') is distinct from 'array' or jsonb_array_length(t->'columns') not between 1 and 50 then raise exception 'Invalid columns'; end if;
  for c in select value from jsonb_array_elements(t->'columns') loop
   k := c->>'name';
   if coalesce(k,'') !~ '^[a-z][a-z0-9_]{0,47}$' or k=any(cn) or coalesce(c->>'type','') not in ('INTEGER','DOUBLE','VARCHAR','BOOLEAN','TIMESTAMP') then raise exception 'Invalid column'; end if;
   cn := array_append(cn,k);
  end loop;
  if jsonb_typeof(t->'rows') is distinct from 'array' or jsonb_array_length(t->'rows')>5000 then raise exception 'Invalid rows'; end if;
  for r in select value from jsonb_array_elements(t->'rows') loop
   if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r)<>cardinality(cn) then raise exception 'Invalid row width'; end if;
   idx := 0;
   for c in select value from jsonb_array_elements(t->'columns') loop
    v := r->idx; k := c->>'type';
    if v <> 'null'::jsonb and (
      (k in ('INTEGER','DOUBLE') and jsonb_typeof(v)<>'number') or
      (k='INTEGER' and ((v#>>'{}')::numeric <> trunc((v#>>'{}')::numeric) or (v#>>'{}')::numeric not between -2147483648 and 2147483647)) or
      (k='BOOLEAN' and jsonb_typeof(v)<>'boolean') or
      (k in ('VARCHAR','TIMESTAMP') and jsonb_typeof(v)<>'string') or
      (k='TIMESTAMP' and (v#>>'{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}$')
    ) then raise exception 'Invalid seed value'; end if;
    if k='TIMESTAMP' and v <> 'null'::jsonb then perform (v#>>'{}')::timestamp; end if;
    idx := idx+1;
   end loop;
  end loop;
 end loop;
 for t in select value from jsonb_array_elements(d->'tables') loop
  if jsonb_typeof(t->'references') is distinct from 'array' then raise exception 'Missing references'; end if;
  for r in select value from jsonb_array_elements(t->'references') loop
   if not exists(select 1 from jsonb_array_elements(t->'columns') a, jsonb_array_elements(d->'tables') b, lateral jsonb_array_elements(b->'columns') c
    where a->>'name'=r->>'column' and b->>'name'=r->>'table' and c->>'name'=r->>'target' and a->>'type'=c->>'type') then raise exception 'Invalid relationship'; end if;
   select value into target_table from jsonb_array_elements(d->'tables') where value->>'name'=r->>'table';
   select ordinality::integer-1 into source_index from jsonb_array_elements(t->'columns') with ordinality where value->>'name'=r->>'column';
   select ordinality::integer-1 into target_index from jsonb_array_elements(target_table->'columns') with ordinality where value->>'name'=r->>'target';
   if exists(select 1 from jsonb_array_elements(t->'rows') s where s->source_index <> 'null'::jsonb
     and not exists(select 1 from jsonb_array_elements(target_table->'rows') z where z->target_index=s->source_index)) then
    raise exception 'Relationship contains missing values';
   end if;
  end loop;
 end loop;
 if jsonb_typeof(d->'objectives') is distinct from 'array' or jsonb_array_length(d->'objectives') not between 1 and 30 then raise exception 'Provide objectives'; end if;
 for o in select value from jsonb_array_elements(d->'objectives') loop
  k := o->>'id';
  if coalesce(k,'') !~ '^[a-z][a-z0-9_]{0,47}$' or k=any(seen) or
   coalesce(length(trim(o->>'title')),0)=0 or coalesce(length(trim(o->>'description')),0)=0 or coalesce(length(trim(o->>'instructions')),0)=0 then raise exception 'Invalid objective'; end if;
  if jsonb_typeof(o->'requires') is distinct from 'array' or exists(select 1 from jsonb_array_elements_text(o->'requires') x where not(x=any(seen))) then raise exception 'Dependencies must precede objective'; end if;
  if jsonb_typeof(o->'expected'->'columns') is distinct from 'array' or jsonb_array_length(o->'expected'->'columns') not between 1 and 50 or
   jsonb_typeof(o->'expected'->'rows') is distinct from 'array' or jsonb_array_length(o->'expected'->'rows') not between 1 and 500 then raise exception 'Invalid expected result'; end if;
  for c in select value from jsonb_array_elements(o->'expected'->'columns') loop
   if coalesce(c->>'name','') !~ '^[a-z][a-z0-9_]{0,47}$' or coalesce(c->>'kind','') not in ('text','number','boolean','timestamp') then raise exception 'Invalid expected column'; end if;
  end loop;
  if (select count(distinct x->>'name') from jsonb_array_elements(o->'expected'->'columns') x) <> jsonb_array_length(o->'expected'->'columns') then raise exception 'Duplicate expected column'; end if;
  for r in select value from jsonb_array_elements(o->'expected'->'rows') loop
   if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r)<>jsonb_array_length(o->'expected'->'columns') then raise exception 'Invalid expected row'; end if;
   idx := 0;
   for c in select value from jsonb_array_elements(o->'expected'->'columns') loop
    v := r->idx; k := c->>'kind';
    if v <> 'null'::jsonb and jsonb_typeof(v) <> (case k when 'number' then 'number' when 'boolean' then 'boolean' else 'string' end) then raise exception 'Expected value type does not match column'; end if;
    idx := idx+1;
   end loop;
  end loop;
  if jsonb_typeof(o->'hints') is distinct from 'array' or jsonb_array_length(o->'hints')<>3 then raise exception 'Three hints required'; end if;
  n := 0;
  for h in select value from jsonb_array_elements(o->'hints') loop
   n := n+1;
   if coalesce(h->>'level','')<>n::text or coalesce(length(trim(h->>'title')),0)=0 or coalesce(length(trim(h->>'content')),0)=0 then raise exception 'Invalid hint sequence'; end if;
  end loop;
  seen := array_append(seen,o->>'id');
 end loop;
end; $$;
revoke all on function private.validate_case_document(jsonb) from public,anon,authenticated;

create function public.manage_case(p_action text,p_id uuid,p_slug text,p_document jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_version uuid; v_num integer; v_doc jsonb; v_status text; o jsonb; dep text; v_prefix text;
begin
 if not public.is_case_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_action='create' then
  if p_slug !~ '^[a-z][a-z0-9-]{2,63}$' or p_document is null or jsonb_typeof(p_document)<>'object' then raise exception 'Invalid case'; end if;
  if p_slug in ('midnight-ledger','silent-platform','glasshouse','harbor','archive','blackout-protocol') or p_slug like 'managed-%' then raise exception 'Slug reserved for existing cases'; end if;
  insert into public.managed_cases(slug,document) values(p_slug,p_document) returning id into v_id;
 else
  select id,document,status into v_id,v_doc,v_status from public.managed_cases where id=p_id for update;
  if not found then raise exception 'Case not found'; end if;
  if p_action='edit' then
   if p_document is null or jsonb_typeof(p_document)<>'object' then raise exception 'Invalid document'; end if;
   update public.managed_cases set document=p_document,updated_at=now() where id=v_id;
  elsif p_action='publish' then
   if v_status='archived' then raise exception 'Restore case before publishing'; end if;
   perform private.validate_case_document(v_doc);
   select coalesce(max(version),0)+1 into v_num from public.managed_case_versions where case_id=v_id;
   insert into public.managed_case_versions(case_id,version,document) values(v_id,v_num,v_doc) returning id into v_version;
   v_prefix := 'managed-'||v_version::text;
   for o in select value from jsonb_array_elements(v_doc->'objectives') loop
    insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,prerequisites)
    values(v_prefix,v_prefix||'-'||(o->>'id'),o->'expected'->'columns',o->'expected'->'rows',
      array(select v_prefix||'-'||value from jsonb_array_elements_text(o->'requires')));
   end loop;
   update public.managed_cases set status='published',published_version=v_version,updated_at=now() where id=v_id;
  elsif p_action='unpublish' then
   if v_status<>'published' then raise exception 'Case is not published'; end if;
   update public.managed_cases set status='draft',updated_at=now() where id=v_id;
  elsif p_action='archive' then
   update public.managed_cases set status='archived',updated_at=now() where id=v_id;
  elsif p_action='restore' then
   if v_status<>'archived' then raise exception 'Case is not archived'; end if;
   update public.managed_cases set status='draft',updated_at=now() where id=v_id;
  else raise exception 'Unknown action'; end if;
 end if;
 insert into public.case_admin_audit(admin_id,case_id,action) values(auth.uid(),v_id,p_action);
 if p_action='edit' then
  if v_doc->'tables' is distinct from p_document->'tables' then insert into public.case_admin_audit(admin_id,case_id,action) values(auth.uid(),v_id,'dataset-changed'); end if;
  if v_doc->'objectives' is distinct from p_document->'objectives' then insert into public.case_admin_audit(admin_id,case_id,action) values(auth.uid(),v_id,'objectives-changed'); end if;
  if jsonb_path_query_array(v_doc,'$.objectives[*].hints') is distinct from jsonb_path_query_array(p_document,'$.objectives[*].hints') then
   insert into public.case_admin_audit(admin_id,case_id,action) values(auth.uid(),v_id,'hints-changed');
  end if;
 end if;
 return v_id;
end; $$;
revoke all on function public.manage_case(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_case(text,uuid,text,jsonb) to authenticated;

-- Only the currently published version is public. Existing players can resume
-- their own saved versions, and historical progress is never rewritten.
create function public.published_cases() returns table(version_id uuid,slug text,document jsonb)
language sql stable security definer set search_path = '' as $$
 select v.id,c.slug,v.document from public.managed_cases c join public.managed_case_versions v on v.id=c.published_version where c.status='published';
$$;
create function public.managed_case_version(p_version uuid) returns jsonb language sql stable security definer set search_path = '' as $$
 select v.document from public.managed_case_versions v join public.managed_cases c on c.id=v.case_id
 where v.id=p_version and ((c.status='published' and c.published_version=v.id) or
 exists(select 1 from public.case_progress p where p.user_id=auth.uid() and p.case_id='managed-'||v.id::text));
$$;
revoke all on function public.published_cases(),public.managed_case_version(uuid) from public,anon,authenticated;
grant execute on function public.published_cases(),public.managed_case_version(uuid) to anon,authenticated;

-- Stop new sessions for archived or superseded versions even via direct RPC.
alter function private.ensure_case_session(uuid,text) rename to ensure_case_session_base;
create function private.ensure_case_session(p_user uuid,p_case text) returns uuid language plpgsql security definer set search_path = '' as $$
begin
 if p_case like 'managed-%' and not exists(
  select 1 from public.managed_cases c join public.managed_case_versions v on v.id=c.published_version
  where c.status='published' and 'managed-'||v.id::text=p_case
 ) and not exists(select 1 from public.case_progress where user_id=p_user and case_id=p_case) then
  raise exception 'Case is not available';
 end if;
 return private.ensure_case_session_base(p_user,p_case);
end; $$;
revoke all on function private.ensure_case_session(uuid,text),private.ensure_case_session_base(uuid,text) from public,anon,authenticated;
create function public.admin_dashboard_counts() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.is_case_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
 return jsonb_build_object('cases',(select count(*) from public.managed_cases),'published',(select count(*) from public.managed_cases where status='published'),'draft',(select count(*) from public.managed_cases where status='draft'),'archived',(select count(*) from public.managed_cases where status='archived'),'detectives',(select count(*) from public.profiles),
 'completed',(select count(*) from public.case_progress where status='completed'));
end; $$;
revoke all on function public.admin_dashboard_counts() from public,anon,authenticated;
grant execute on function public.admin_dashboard_counts() to authenticated;


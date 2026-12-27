-- Phase 14 Step 2B.3. Review and apply only to a disposable local database first.
begin;

alter table private.objective_rules add column expected_ordered boolean;
alter table private.reward_objectives add column expected_ordered boolean;

create table private.objective_ordering_reviews (
  objective_id text primary key,
  case_id text not null,
  reason_code text not null,
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  constraint objective_ordering_reviews_rule_fk foreign key (case_id, objective_id)
    references private.objective_rules(case_id, objective_id) on delete restrict
);
alter table private.objective_ordering_reviews enable row level security;
revoke all on private.objective_ordering_reviews from public, anon, authenticated;

-- Historical values are never presumed to be verified.
alter table private.reward_events
  add column provenance text not null default 'legacy',
  add column join_designated_at_award boolean,
  add constraint reward_events_provenance_check check (provenance in ('legacy','verified')),
  add constraint reward_events_join_snapshot_check check (
    (provenance = 'verified' and reward_type = 'objective' and join_designated_at_award is not null)
    or ((provenance = 'legacy' or reward_type = 'case-completion') and join_designated_at_award is null)
  );
alter table private.reward_events alter column provenance drop default;

alter table private.objective_challenges
  add constraint objective_challenges_id_user_unique unique (id,user_id);
create table private.objective_submission_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  challenge_id uuid not null,
  request_id uuid not null,
  payload_digest bytea not null check (octet_length(payload_digest) = 32),
  outcome text not null check (outcome in ('correct','case-solved','incorrect','incomplete','empty','truncated')),
  response_data jsonb not null check (jsonb_typeof(response_data) = 'object')
    check (octet_length(response_data::text) <= 16384),
  created_at timestamptz not null default clock_timestamp(),
  constraint submission_receipts_challenge_owner_fk foreign key (challenge_id,user_id)
    references private.objective_challenges(id,user_id) on update restrict on delete restrict,
  constraint submission_receipts_user_request_unique unique (user_id,request_id)
);
create index submission_receipts_challenge_time_idx on private.objective_submission_receipts(challenge_id,created_at);
create index submission_receipts_user_time_idx on private.objective_submission_receipts(user_id,created_at);
alter table private.objective_submission_receipts enable row level security;
revoke all on private.objective_submission_receipts from public, anon, authenticated;

create index reward_events_verified_objective_idx on private.reward_events(user_id)
  where provenance = 'verified' and reward_type = 'objective';

-- Resolve ordering from a version document only after verifying its identity and result.
-- Returns NULL for malformed, missing or ambiguous definitions.
create function private.managed_rule_ordering(p_case text,p_objective text,p_columns jsonb,p_rows jsonb)
returns boolean language plpgsql stable set search_path = '' as $$
declare v_doc jsonb; v_obj jsonb; v_count integer; v_version uuid;
begin
  if p_case is null or p_case !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  v_version := substring(p_case from 9)::uuid;
  select document into v_doc from public.managed_case_versions where id = v_version;
  if not found or jsonb_typeof(v_doc->'objectives') is distinct from 'array' then return null; end if;
  select count(*) into v_count from jsonb_array_elements(v_doc->'objectives') o
    where p_objective = p_case || '-' || (o->>'id');
  if v_count <> 1 then return null; end if;
  select o into v_obj from jsonb_array_elements(v_doc->'objectives') o
    where p_objective = p_case || '-' || (o->>'id');
  if jsonb_typeof(v_obj->'expected') is distinct from 'object'
    or v_obj->'expected'->'columns' is distinct from p_columns
    or v_obj->'expected'->'rows' is distinct from p_rows then return null; end if;
  if not ((v_obj->'expected') ? 'ordered') then return false; end if;
  if jsonb_typeof(v_obj->'expected'->'ordered') is distinct from 'boolean' then return null; end if;
  return (v_obj->'expected'->>'ordered')::boolean;
end;
$$;
revoke all on function private.managed_rule_ordering(text,text,jsonb,jsonb) from public, anon, authenticated;

-- The built-in manifest is embedded in the verification function.
create function private.builtin_rule_verified(
  p_case text,p_id text,p_columns jsonb,p_rows jsonb,p_prerequisites text[],p_mandatory boolean
) returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1 from (values

  ('silent-platform','silent-office-access','[{"name":"name","kind":"text"},{"name":"visits","kind":"number"}]','[["Iris Chen",2]]','{}'),
  ('silent-platform','silent-office-evidence','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Unmarked tea cup","Iris Chen"],["Altered shift sheet","Owen Marsh"]]','{silent-office-access}'),
  ('silent-platform','silent-signal-trail','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Signal override","Caleb Moss"]]','{silent-office-evidence}'),
  ('harbor','harbor-pier-access','[{"name":"name","kind":"text"}]','[["Mara Flint"]]','{}'),
  ('harbor','harbor-cargo-trail','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Broken seal","Mara Flint"],["Shift ledger","Theo Banks"]]','{harbor-pier-access}'),
  ('harbor','harbor-gate-record','[{"name":"label","kind":"text"},{"name":"name","kind":"text"}]','[["Gate camera still","Nell Avery"]]','{harbor-cargo-trail}')
    ) as m(case_id,objective_id,cols,rows,prereqs)
    where m.case_id = p_case and m.objective_id = p_id
      and m.cols::jsonb = p_columns and m.rows::jsonb = p_rows
      and m.prereqs::text[] = p_prerequisites and p_mandatory is true
  );
$$;
revoke all on function private.builtin_rule_verified(text,text,jsonb,jsonb,text[],boolean) from public, anon, authenticated;

update private.objective_rules r set expected_ordered = false
from private.reward_objectives o
where o.case_id = r.case_id and o.objective_id = r.objective_id and o.case_version = 'v1'
  and private.builtin_rule_verified(r.case_id,r.objective_id,r.expected_columns,r.expected_rows,r.prerequisites,r.mandatory);

update private.objective_rules r
set expected_ordered = private.managed_rule_ordering(r.case_id,r.objective_id,r.expected_columns,r.expected_rows)
from private.reward_objectives o
where o.case_id = r.case_id and o.objective_id = r.objective_id
  and r.case_id = 'managed-' || o.case_version and r.case_id like 'managed-%';

update private.reward_objectives o set expected_ordered = r.expected_ordered
from private.objective_rules r where r.case_id = o.case_id and r.objective_id = o.objective_id;

insert into private.objective_ordering_reviews(objective_id,case_id,reason_code)
select objective_id,case_id,case when case_id like 'managed-%'
  then 'unresolved_managed_definition' else 'unknown_or_mismatched_builtin' end
from private.objective_rules where expected_ordered is null;

-- A managed rule must agree with the immutable version before it can be registered.
create function private.guard_objective_ordering() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ordered boolean;
begin
  if tg_op = 'UPDATE' then
    if new is distinct from old then
      raise exception 'Registered objective rules are immutable' using errcode = '42501';
    end if;
    return new;
  end if;
  if private.builtin_rule_verified(new.case_id,new.objective_id,new.expected_columns,new.expected_rows,new.prerequisites,new.mandatory) then
    if new.expected_ordered is null then new.expected_ordered := false; end if;
    if new.expected_ordered is distinct from false then raise exception 'Invalid built-in ordering'; end if;
  elsif new.case_id like 'managed-%' then
    v_ordered := private.managed_rule_ordering(new.case_id,new.objective_id,new.expected_columns,new.expected_rows);
    if new.expected_ordered is null or v_ordered is null or new.expected_ordered is distinct from v_ordered then
      raise exception 'Invalid managed ordering';
    end if;
  else
    raise exception 'Unknown objective definition';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_objective_ordering() from public, anon, authenticated;
create trigger guard_objective_ordering before insert or update on private.objective_rules
  for each row execute function private.guard_objective_ordering();

create or replace function private.register_reward_objective(p_case_id text,p_objective_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_version text; v_rule private.objective_rules%rowtype; v_ordered boolean;
begin
  select * into strict v_rule from private.objective_rules
    where case_id = p_case_id and objective_id = p_objective_id;
  if p_case_id like 'managed-%' then
    v_version := substring(p_case_id from 9);
    v_ordered := private.managed_rule_ordering(p_case_id,p_objective_id,v_rule.expected_columns,v_rule.expected_rows);
  else
    v_version := 'v1';
    if not private.builtin_rule_verified(p_case_id,p_objective_id,v_rule.expected_columns,v_rule.expected_rows,v_rule.prerequisites,v_rule.mandatory) then
      raise exception 'Unknown objective';
    end if;
    v_ordered := false;
  end if;
  if v_ordered is null or v_rule.expected_ordered is distinct from v_ordered then
    raise exception 'Ordering metadata mismatch';
  end if;
  insert into private.reward_case_versions(case_id,case_version) values(p_case_id,v_version) on conflict do nothing;
  insert into private.reward_objectives(case_id,case_version,objective_id,expected_ordered)
    values(p_case_id,v_version,p_objective_id,v_ordered);
end;
$$;
create or replace function private.on_reward_objective_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.register_reward_objective(new.case_id,new.objective_id);
  return new;
end;
$$;
revoke all on function private.register_reward_objective(text,text), private.on_reward_objective_insert()
  from public, anon, authenticated;

-- Verify ordering agreement at every issuance and submission.
create function private.reward_rule_available(p_case text,p_version text,p_objective text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from private.objective_rules r join private.reward_objectives o
    on o.case_id = r.case_id and o.objective_id = r.objective_id
    where r.case_id = p_case and r.objective_id = p_objective and o.case_version = p_version
      and r.expected_ordered is not null and o.expected_ordered = r.expected_ordered);
$$;
revoke all on function private.reward_rule_available(text,text,text) from public, anon, authenticated;

create function private.guard_reward_ordering() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (new.case_id,new.case_version,new.objective_id,new.expected_ordered)
      is distinct from (old.case_id,old.case_version,old.objective_id,old.expected_ordered) then
      raise exception 'Reward ordering is immutable';
    end if;
    return new;
  end if;
  if new.expected_ordered is null or not exists (
    select 1 from private.objective_rules r
    where r.case_id = new.case_id and r.objective_id = new.objective_id
      and r.expected_ordered = new.expected_ordered
  ) then
    raise exception 'Reward ordering mismatch';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_reward_ordering() from public, anon, authenticated;
create trigger guard_reward_ordering before insert or update on private.reward_objectives
  for each row execute function private.guard_reward_ordering();

create or replace function private.validate_case_document(d jsonb) returns void language plpgsql set search_path = '' as $$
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
   if not exists(select 1 from jsonb_array_elements(t->'columns') a, jsonb_array_elements(d->'tables') b, lateral jsonb_array_elements(b->'columns') target_col
    where a->>'name'=r->>'column' and b->>'name'=r->>'table' and target_col->>'name'=r->>'target' and a->>'type'=target_col->>'type') then raise exception 'Invalid relationship'; end if;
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
  if (o->'expected') ? 'ordered' and
    jsonb_typeof(o->'expected'->'ordered') is distinct from 'boolean' then
    raise exception 'Invalid ordering metadata';
  end if;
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

create or replace function public.manage_case(p_action text,p_id uuid,p_slug text,p_document jsonb)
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
    insert into private.objective_rules(case_id,objective_id,expected_columns,expected_rows,prerequisites,expected_ordered)
    values(v_prefix,v_prefix||'-'||(o->>'id'),o->'expected'->'columns',o->'expected'->'rows',
      array(select v_prefix||'-'||value from jsonb_array_elements_text(o->'requires')),
      case when not ((o->'expected') ? 'ordered') then false else (o->'expected'->>'ordered')::boolean end);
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

create or replace function public.issue_objective_challenge(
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
  if not private.reward_rule_available(p_case_id,p_case_version,p_objective_id) then
    raise exception 'Objective unavailable' using errcode = '42501';
  end if;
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
-- Keep the existing unordered comparator after validating type families and shape.
create function private.check_verified_result(
  p_columns jsonb,p_rows jsonb,p_expected_columns jsonb,p_expected_rows jsonb,
  p_truncated boolean,p_ordered boolean
) returns text language plpgsql immutable set search_path = '' as $$
declare
  v_expected jsonb; v_actual jsonb; v_row jsonb; v_mapped jsonb;
  v_indexes integer[] := '{}'; v_index integer; v_type text; v_kind text;
  v_pos integer := 0; v_col integer; v_cell jsonb; v_expected_row jsonb;
begin
  if p_truncated is distinct from false or p_ordered is null then return 'incorrect'; end if;
  if jsonb_typeof(p_columns) is distinct from 'array' or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_typeof(p_expected_columns) is distinct from 'array'
    or jsonb_typeof(p_expected_rows) is distinct from 'array' then return 'incorrect'; end if;
  if jsonb_array_length(p_columns) <> jsonb_array_length(p_expected_columns)
    or jsonb_array_length(p_columns) not between 1 and 50 or jsonb_array_length(p_rows) > 500 then return 'incorrect'; end if;
  for v_expected in select value from jsonb_array_elements(p_expected_columns) loop
    select ordinality::integer - 1, value into v_index,v_actual
      from jsonb_array_elements(p_columns) with ordinality
      where lower(value->>'name') = lower(v_expected->>'name') limit 1;
    if not found or v_index = any(v_indexes) then return 'incorrect'; end if;
    v_type := lower(coalesce(v_actual->>'type','')); v_kind := v_expected->>'kind';
    if not coalesce(case v_kind
      when 'number' then v_type ~ '(int|float|double|decimal|numeric|hugeint)'
      when 'text' then v_type ~ '(utf8|string|varchar|char|text)'
      when 'boolean' then v_type ~ 'bool'
      when 'timestamp' then v_type ~ '(timestamp|date|time)'
      else false end,false) then return 'incorrect'; end if;
    v_indexes := array_append(v_indexes,v_index);
  end loop;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) is distinct from 'array' then return 'incorrect'; end if;
    if jsonb_array_length(v_row) <> cardinality(v_indexes) then return 'incorrect'; end if;
    v_mapped := '[]'::jsonb; v_col := 0;
    foreach v_index in array v_indexes loop
      v_cell := v_row->v_index; v_kind := p_expected_columns->v_col->>'kind';
      if v_cell <> 'null'::jsonb and jsonb_typeof(v_cell) is distinct from
        (case v_kind when 'number' then 'number' when 'boolean' then 'boolean' else 'string' end) then
        return 'incorrect';
      end if;
      v_mapped := v_mapped || jsonb_build_array(v_cell); v_col := v_col + 1;
    end loop;
    if p_ordered then
      v_expected_row := p_expected_rows->v_pos;
      if v_expected_row is null or v_mapped is distinct from v_expected_row then return 'incorrect'; end if;
    end if;
    v_pos := v_pos + 1;
  end loop;
  if p_ordered then
    if v_pos = 0 and jsonb_array_length(p_expected_rows) > 0 then return 'empty'; end if;
    if v_pos < jsonb_array_length(p_expected_rows) then return 'incomplete'; end if;
    return 'correct';
  end if;
  return private.check_result(p_columns,p_rows,p_expected_columns,p_expected_rows,false);
end;
$$;
revoke all on function private.check_verified_result(jsonb,jsonb,jsonb,jsonb,boolean,boolean) from public, anon, authenticated;

create function private.refresh_verified_achievements(p_user uuid,p_case text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ids jsonb := '[]'::jsonb; v_id text; v_eligible boolean;
begin
  for v_id,v_eligible in
    select * from (values
      ('first-discovery', exists(select 1 from public.objective_progress where user_id=p_user and status='completed')),
      ('first-case-solved', exists(select 1 from public.case_progress where user_id=p_user and status='completed')),
      ('no-hints-needed', exists(select 1 from public.case_progress where user_id=p_user and status='completed' and hint_count=0)),
      ('sql-explorer', (select count(distinct (case_id,case_version,objective_id)) >= 10 from private.reward_events
        where user_id=p_user and provenance='verified' and reward_type='objective')),
      ('join-specialist', (select count(distinct (case_id,case_version,objective_id)) >= 3 from private.reward_events
        where user_id=p_user and provenance='verified' and reward_type='objective' and join_designated_at_award is true)),
      ('evidence-collector', (select count(*) >= 6 from public.objective_progress where user_id=p_user and status='completed')),
      ('perfect-investigation', exists(select 1 from public.case_progress where user_id=p_user and status='completed' and score=1000)),
      ('master-investigator', (select count(distinct case when v.id is not null then v.case_id::text else p.case_id end) >= 2
        from public.case_progress p left join public.managed_case_versions v on p.case_id='managed-' || v.id::text
        where p.user_id=p_user and p.status='completed' and
          (p.case_id in ('silent-platform','harbor') or v.id is not null)))
    ) as eligible(id,met) where met
  loop
    insert into public.user_achievements(user_id,achievement_id,case_id)
      values(p_user,v_id,p_case) on conflict (user_id,achievement_id) do nothing;
    if found then v_ids := v_ids || jsonb_build_array(v_id); end if;
  end loop;
  return v_ids;
end;
$$;
revoke all on function private.refresh_verified_achievements(uuid,text) from public, anon, authenticated;
-- Telemetry remains available to signed-in players and has no reward effects.
create or replace function public.record_query_attempt(p_case_id text,p_fingerprint text,p_success boolean,p_join boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_session uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid fingerprint' using errcode='22023'; end if;
  perform 1 from public.user_progress where user_id=v_user for update;
  if not found then raise exception 'Progress unavailable'; end if;
  v_session := private.ensure_case_session(v_user,p_case_id);
  if v_session is null then return; end if;
  update public.case_progress set sql_attempts=sql_attempts+1 where user_id=v_user and case_id=p_case_id;
  update public.investigation_sessions set sql_attempts=sql_attempts+1,last_activity_at=now() where id=v_session;
  if p_success is true then
    insert into public.investigation_queries(user_id,fingerprint,has_join)
      values(v_user,p_fingerprint,coalesce(p_join,false)) on conflict do nothing;
  end if;
end;
$$;

-- Fail closed even if an old caller retains the function signature.
create or replace function public.submit_objective_result(p_case_id text,p_objective_id text,p_columns jsonb,p_rows jsonb,p_truncated boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Use verified objective submission' using errcode='42501';
end;
$$;
revoke all on function public.submit_objective_result(text,text,jsonb,jsonb,boolean) from public, anon, authenticated;
create or replace function private.refresh_achievements(p_user uuid,p_case text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Legacy achievement writer disabled' using errcode='42501';
end;
$$;
revoke all on function private.refresh_achievements(uuid,text) from public, anon, authenticated;

-- Verifies submitted structured evidence against trusted definitions. Browser-local
-- SQL execution and authorship cannot be proven by this RPC.
create function public.submit_verified_objective_result(
  p_challenge_id uuid,p_case_id text,p_case_version text,p_objective_id text,
  p_columns jsonb,p_rows jsonb,p_truncated boolean,p_request_id uuid
) returns jsonb language plpgsql security definer
set search_path = '' set lock_timeout = '3s' as $$
declare
  v_user uuid := auth.uid(); v_payload jsonb; v_digest bytea; v_receipt private.objective_submission_receipts%rowtype;
  v_challenge private.objective_challenges%rowtype; v_rule private.objective_rules%rowtype;
  v_now timestamptz; v_count integer; v_bad integer; v_reason text; v_retry integer;
  v_row jsonb; v_col jsonb; v_cell jsonb; v_outcome text; v_session uuid;
  v_attempts integer; v_hints integer; v_xp integer; v_case_xp integer := 0;
  v_required integer; v_completed integer; v_total_hints integer; v_checks integer;
  v_score integer; v_total integer; v_level integer; v_join boolean; v_awards jsonb; v_response jsonb;
  v_prior_objective boolean := false; v_prior_case boolean := false; v_case_solved boolean := false;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_challenge_id is null or p_request_id is null or p_case_id is null or p_case_version is null
    or p_objective_id is null or length(p_case_id) not between 1 and 100
    or length(p_case_version) not between 1 and 64 or length(p_objective_id) not between 1 and 200
    or p_truncated is null then return jsonb_build_object('outcome','invalid_payload'); end if;
  if jsonb_typeof(p_columns) is distinct from 'array' or jsonb_typeof(p_rows) is distinct from 'array' then
    return jsonb_build_object('outcome','invalid_payload'); end if;
  if jsonb_array_length(p_rows) > 500 then return jsonb_build_object('outcome','row_limit_exceeded'); end if;
  if jsonb_array_length(p_columns) not between 1 and 50 then return jsonb_build_object('outcome','invalid_payload'); end if;
  v_payload := jsonb_build_object('challenge_id',p_challenge_id,'case_id',p_case_id,'case_version',p_case_version,
    'objective_id',p_objective_id,'columns',p_columns,'rows',p_rows,'truncated',p_truncated);
  if octet_length(v_payload::text) > 262144 then return jsonb_build_object('outcome','payload_too_large'); end if;
  for v_col in select value from jsonb_array_elements(p_columns) loop
    if jsonb_typeof(v_col) is distinct from 'object' or jsonb_typeof(v_col->'name') is distinct from 'string'
      or jsonb_typeof(v_col->'type') is distinct from 'string'
      or length(v_col->>'name') not between 1 and 200 or length(v_col->>'type') not between 1 and 100 then
      return jsonb_build_object('outcome','invalid_payload'); end if;
  end loop;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) is distinct from 'array' then return jsonb_build_object('outcome','invalid_payload'); end if;
    if jsonb_array_length(v_row) <> jsonb_array_length(p_columns) then return jsonb_build_object('outcome','invalid_payload'); end if;
    for v_cell in select value from jsonb_array_elements(v_row) loop
      if jsonb_typeof(v_cell) not in ('string','number','boolean','null')
        or (jsonb_typeof(v_cell)='string' and length(v_cell#>>'{}') > 10000) then
        return jsonb_build_object('outcome','invalid_payload'); end if;
    end loop;
  end loop;
  v_digest := pg_catalog.sha256(pg_catalog.convert_to(v_payload::text,'UTF8'));
  -- Serializes submissions, hint reveals, challenge issuance, cleanup and account deletion.
  perform 1 from public.user_progress where user_id=v_user for update;
  if not found then return jsonb_build_object('outcome','account_unavailable'); end if;
  select * into v_receipt from private.objective_submission_receipts
    where user_id=v_user and request_id=p_request_id;
  if found then
    if v_receipt.payload_digest is distinct from v_digest then return jsonb_build_object('outcome','request_conflict'); end if;
    return v_receipt.response_data;
  end if;
  if p_case_id like 'managed-%' then
    if p_case_id !~ '^managed-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or p_case_version <> substring(p_case_id from 9) then return jsonb_build_object('outcome','stale_version'); end if;
    perform 1 from public.managed_cases c join public.managed_case_versions v
      on v.id=c.published_version and v.case_id=c.id
      where c.status='published' and v.id::text=p_case_version for share of c;
    if not found then return jsonb_build_object('outcome','stale_version'); end if;
  elsif p_case_id not in ('silent-platform','harbor') or p_case_version <> 'v1' then
    return jsonb_build_object('outcome','case_unavailable');
  end if;
  select * into v_challenge from private.objective_challenges
    where id=p_challenge_id and user_id=v_user and case_id=p_case_id
      and case_version=p_case_version and objective_id=p_objective_id for update;
  if not found then return jsonb_build_object('outcome','challenge_mismatch'); end if;
  v_now := clock_timestamp();
  if v_challenge.consumed_at is not null then return jsonb_build_object('outcome','challenge_consumed'); end if;
  if v_challenge.expires_at <= v_now or v_challenge.created_at > v_now then return jsonb_build_object('outcome','challenge_expired'); end if;
  if not private.reward_rule_available(p_case_id,p_case_version,p_objective_id) then
    return jsonb_build_object('outcome','objective_unavailable'); end if;
  select * into strict v_rule from private.objective_rules where case_id=p_case_id and objective_id=p_objective_id;
  select join_designated into strict v_join from private.reward_objectives
    where case_id=p_case_id and case_version=p_case_version and objective_id=p_objective_id for share;
  if exists(select 1 from unnest(v_rule.prerequisites) as d(id) where not exists(
    select 1 from public.objective_progress p where p.user_id=v_user and p.case_id=p_case_id
      and p.objective_id=d.id and p.status='completed')) then return jsonb_build_object('outcome','locked'); end if;
  if exists(select 1 from public.objective_progress where user_id=v_user and case_id=p_case_id
      and objective_id=p_objective_id and status='completed')
    or exists(select 1 from public.case_progress where user_id=v_user and case_id=p_case_id and status='completed') then
    return jsonb_build_object('outcome','already-completed'); end if;

  select count(*),count(*) filter(where outcome in ('incorrect','incomplete','empty'))
    into v_count,v_bad from private.objective_submission_receipts where challenge_id=p_challenge_id;
  if v_count >= 10 then v_reason := 'challenge_limit';
  elsif v_bad >= 5 then v_reason := 'challenge_incorrect_limit'; end if;
  if v_reason is not null then
    return jsonb_build_object('outcome','rate_limited','reason',v_reason,
      'retry_after_seconds',greatest(1,ceil(extract(epoch from v_challenge.expires_at-v_now))::integer)); end if;
  select count(*),count(*) filter(where outcome in ('incorrect','incomplete','empty'))
    into v_count,v_bad from private.objective_submission_receipts
    where user_id=v_user and created_at > v_now-interval '10 minutes';
  if v_count >= 30 then v_reason := 'user_window';
  elsif v_bad >= 15 then v_reason := 'user_incorrect_window'; end if;
  if v_reason is not null then
    select greatest(1,ceil(extract(epoch from min(created_at)+interval '10 minutes'-v_now))::integer)
      into v_retry from private.objective_submission_receipts where user_id=v_user
      and created_at > v_now-interval '10 minutes'
      and (v_reason='user_window' or outcome in ('incorrect','incomplete','empty'));
    return jsonb_build_object('outcome','rate_limited','reason',v_reason,'retry_after_seconds',v_retry);
  end if;
  if p_truncated then
    v_outcome := 'truncated';
  else
    v_outcome := private.check_verified_result(p_columns,p_rows,v_rule.expected_columns,v_rule.expected_rows,false,v_rule.expected_ordered);
  end if;
  if v_outcome='correct' then
    if not private.consume_objective_challenge(p_challenge_id,p_case_id,p_case_version,p_objective_id) then
      return jsonb_build_object('outcome','challenge_expired'); end if;
  elsif clock_timestamp() >= v_challenge.expires_at then
    return jsonb_build_object('outcome','challenge_expired');
  end if;
  if v_outcome='truncated' then
    v_response := jsonb_build_object('outcome','truncated');
  else
    v_session := private.ensure_case_session(v_user,p_case_id);
    if v_session is null then raise exception 'Investigation unavailable'; end if;
    insert into public.objective_progress(user_id,case_id,objective_id)
      values(v_user,p_case_id,p_objective_id) on conflict do nothing;
    select validation_attempts+1,hints_revealed into strict v_attempts,v_hints
      from public.objective_progress where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id for update;
    update public.objective_progress set validation_attempts=v_attempts
      where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id;
    update public.case_progress set validation_attempts=validation_attempts+1 where user_id=v_user and case_id=p_case_id;
    update public.investigation_sessions set validation_attempts=validation_attempts+1,last_activity_at=now() where id=v_session;
    if v_outcome <> 'correct' then
      v_response := jsonb_build_object('outcome',v_outcome);
    else
      v_xp := 100 + case when v_hints=0 then 25 else 0 end
        + case when v_attempts<=2 then 20 else 0 end + case when v_attempts=1 then 20 else 0 end;
      -- Republished managed cases retain logical objective IDs after the version prefix.
      if p_case_id like 'managed-%' then
        select exists (
          select 1 from public.objective_progress op
          join public.managed_case_versions old_v on op.case_id='managed-' || old_v.id::text
          join public.managed_case_versions cur_v on cur_v.id::text=p_case_version and cur_v.case_id=old_v.case_id
          where op.user_id=v_user and op.status='completed' and old_v.id<>cur_v.id
            and op.objective_id=op.case_id || '-' || substring(p_objective_id from length(p_case_id)+2)
        ) into v_prior_objective;
      end if;
      if v_prior_objective then
        v_xp := 0;
      else
        insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance,join_designated_at_award)
          values(v_user,p_case_id,p_case_version,p_objective_id,'objective',v_xp,'verified',v_join);
      end if;
      update public.objective_progress set status='completed',xp_awarded=v_xp,completed_at=now()
        where user_id=v_user and case_id=p_case_id and objective_id=p_objective_id;
      select count(*) into v_required from private.objective_rules where case_id=p_case_id and mandatory;
      select count(*) into v_completed from public.objective_progress p join private.objective_rules r
        on r.objective_id=p.objective_id and r.case_id=p.case_id
        where p.user_id=v_user and p.case_id=p_case_id and p.status='completed' and r.mandatory;
      if v_required>0 and v_completed=v_required then
        v_case_solved := true;
        select hint_count,validation_attempts into strict v_total_hints,v_checks from public.case_progress
          where user_id=v_user and case_id=p_case_id and status<>'completed' for update;
        v_score := 600+greatest(60,150-10*v_total_hints)+greatest(90,150-10*greatest(0,v_checks-2*v_required))+100;
        if p_case_id like 'managed-%' then
          select exists (
            select 1 from public.case_progress cp
            join public.managed_case_versions old_v on cp.case_id='managed-' || old_v.id::text
            join public.managed_case_versions cur_v on cur_v.id::text=p_case_version and cur_v.case_id=old_v.case_id
            where cp.user_id=v_user and cp.status='completed' and old_v.id<>cur_v.id
          ) into v_prior_case;
        end if;
        if not v_prior_case then
          insert into private.reward_events(user_id,case_id,case_version,objective_id,reward_type,xp_awarded,provenance,join_designated_at_award)
            values(v_user,p_case_id,p_case_version,null,'case-completion',200,'verified',null);
          v_case_xp := 200;
        end if;
        update public.case_progress set status='completed',score=v_score,completed_at=now(),
          xp_earned=(select coalesce(sum(xp_awarded),0)+v_case_xp from public.objective_progress where user_id=v_user and case_id=p_case_id),
          objective_points=600,hint_points=greatest(60,150-10*v_total_hints),
          query_points=greatest(90,150-10*greatest(0,v_checks-2*v_required)),completion_points=100,
          completion_hints_used=v_total_hints,completion_sql_attempts=sql_attempts,
          completion_validation_attempts=v_checks,completion_objectives=v_completed
          where user_id=v_user and case_id=p_case_id;
        update public.investigation_sessions set completed_at=now(),score=v_score,
          xp_earned=(select xp_earned from public.case_progress where user_id=v_user and case_id=p_case_id) where id=v_session;
      else
        update public.case_progress set xp_earned=xp_earned+v_xp where user_id=v_user and case_id=p_case_id;
      end if;
      update public.user_progress set xp=xp+v_xp+v_case_xp,
        level=floor((xp+v_xp+v_case_xp)/250.0)::integer+1,
        rank=private.rank_for_level(floor((xp+v_xp+v_case_xp)/250.0)::integer+1),
        cases_completed=cases_completed+case when v_case_xp>0 then 1 else 0 end,updated_at=now()
        where user_id=v_user returning xp,level into v_total,v_level;
      v_awards := private.refresh_verified_achievements(v_user,p_case_id);
      v_response := jsonb_build_object('outcome',case when v_case_solved then 'case-solved' else 'correct' end,
        'xp_awarded',v_xp+v_case_xp,'case_completion_xp',v_case_xp,'score',v_score,'level',v_level,'new_achievements',v_awards);
    end if;
  end if;
  insert into private.objective_submission_receipts(user_id,challenge_id,request_id,payload_digest,outcome,response_data)
    values(v_user,p_challenge_id,p_request_id,v_digest,
      case when v_outcome='correct' and v_case_solved then 'case-solved' else v_outcome end,v_response);
  return v_response;
exception when lock_not_available then
  return jsonb_build_object('outcome','submission_busy');
end;
$$;
-- Maintenance deletes only expired receipts past their retry guarantee. Each batch
-- takes the same user lock as submission before touching challenges or receipts.
create function private.cleanup_objective_submissions(p_batch integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_now timestamptz; v_receipts integer := 0; v_challenges integer := 0; v_n integer;
begin
  for v_user in select p.user_id from public.user_progress p
    where exists(select 1 from private.objective_challenges c
      where c.user_id=p.user_id and c.expires_at <= clock_timestamp()
        and (not exists(select 1 from private.objective_submission_receipts r where r.challenge_id=c.id)
          or exists(select 1 from private.objective_submission_receipts r where r.challenge_id=c.id
            and r.created_at + interval '24 hours' <= clock_timestamp())))
    order by p.user_id limit greatest(1,least(coalesce(p_batch,100),100))
    for update of p skip locked
  loop
    perform 1 from private.objective_challenges where user_id=v_user order by id for update;
    v_now := clock_timestamp();
    delete from private.objective_submission_receipts r using private.objective_challenges c
      where r.user_id=v_user and c.id=r.challenge_id and c.user_id=r.user_id
        and r.created_at + interval '24 hours' <= v_now and c.expires_at <= v_now;
    get diagnostics v_n = row_count; v_receipts := v_receipts + v_n;
    delete from private.objective_challenges c where c.user_id=v_user and c.expires_at <= v_now
      and not exists(select 1 from private.objective_submission_receipts r where r.challenge_id=c.id and r.user_id=c.user_id);
    get diagnostics v_n = row_count; v_challenges := v_challenges + v_n;
  end loop;
  return jsonb_build_object('receipts_deleted',v_receipts,'challenges_deleted',v_challenges);
end;
$$;
revoke all on function private.cleanup_objective_submissions(integer) from public, anon, authenticated;

-- Only the trusted server may call this after verifying the caller and explicit
-- deletion consent. The browser never supplies the target ID. Storage objects
-- must be resolved through the Storage API before account deletion.
create function public.delete_account_data(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare v_owned boolean := false;
begin
  if p_user is null then raise exception 'Account required' using errcode='22023'; end if;
  perform 1 from public.user_progress where user_id=p_user for update;
  if not found then return jsonb_build_object('outcome','account_unavailable'); end if;
  perform 1 from auth.users where id=p_user for update;
  if not found then return jsonb_build_object('outcome','account_unavailable'); end if;
  -- Prevent Storage writes from racing the ownership checks and account deletion.
  -- A lock timeout aborts the transaction without deleting any account data.
  if to_regclass('storage.objects') is not null then
    execute 'lock table storage.objects in share mode';
  end if;
  if to_regclass('storage.buckets') is not null then
    execute 'lock table storage.buckets in share mode';
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists(select 1 from storage.objects o where coalesce(to_jsonb(o)->>''owner_id'',to_jsonb(o)->>''owner'')=$1)'
      into v_owned using p_user::text;
    if v_owned then return jsonb_build_object('outcome','storage_dependency'); end if;
  end if;
  if to_regclass('storage.buckets') is not null then
    execute 'select exists(select 1 from storage.buckets b where coalesce(to_jsonb(b)->>''owner_id'',to_jsonb(b)->>''owner'')=$1)'
      into v_owned using p_user::text;
    if v_owned then return jsonb_build_object('outcome','storage_dependency'); end if;
  end if;
  perform 1 from private.objective_challenges where user_id=p_user order by id for update;
  delete from private.objective_submission_receipts where user_id=p_user;
  delete from private.objective_challenges where user_id=p_user;
  delete from auth.users where id=p_user;
  if not found then raise exception 'Account deletion failed'; end if;
  return jsonb_build_object('outcome','deleted');
end;
$$;
revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;

revoke all on function public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid)
  from public, anon, authenticated;
grant execute on function public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid)
  to authenticated;

-- Explicit ownership for privileged entry points and helpers.
alter function public.submit_verified_objective_result(uuid,text,text,text,jsonb,jsonb,boolean,uuid) owner to postgres;
alter function public.delete_account_data(uuid) owner to postgres;
alter function private.cleanup_objective_submissions(integer) owner to postgres;
alter function private.refresh_verified_achievements(uuid,text) owner to postgres;
alter function private.guard_objective_ordering() owner to postgres;
alter function private.guard_reward_ordering() owner to postgres;
alter function private.reward_rule_available(text,text,text) owner to postgres;
alter function private.register_reward_objective(text,text) owner to postgres;
alter function private.on_reward_objective_insert() owner to postgres;
alter function public.manage_case(text,uuid,text,jsonb) owner to postgres;
alter function public.issue_objective_challenge(text,text,text) owner to postgres;
alter function public.record_query_attempt(text,text,boolean,boolean) owner to postgres;
alter function public.submit_objective_result(text,text,jsonb,jsonb,boolean) owner to postgres;
alter function private.refresh_achievements(uuid,text) owner to postgres;

commit;

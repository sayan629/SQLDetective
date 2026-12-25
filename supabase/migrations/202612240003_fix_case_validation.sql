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


revoke all on function private.validate_case_document(jsonb) from public, anon, authenticated;
revoke execute on function public.is_case_admin() from public, anon;
grant execute on function public.is_case_admin() to authenticated;

-- Stage 6A. Change candidate discovery only. Preserve the progress-first lock
-- order and recheck expiry and retention after acquiring the locks.
begin;

create or replace function private.cleanup_objective_submissions(p_batch integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_now timestamptz; v_receipts integer := 0; v_challenges integer := 0; v_n integer;
begin
  for v_user in
    with eligible_users as materialized (
      select distinct c.user_id from private.objective_challenges c
      where c.expires_at <= clock_timestamp()
        and (not exists(select 1 from private.objective_submission_receipts r where r.challenge_id=c.id)
          or exists(select 1 from private.objective_submission_receipts r where r.challenge_id=c.id
            and r.created_at + interval '24 hours' <= clock_timestamp()))
    )
    select p.user_id from public.user_progress p
    join eligible_users e on e.user_id=p.user_id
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

-- CREATE OR REPLACE retains the existing owner and EXECUTE privileges.
commit;

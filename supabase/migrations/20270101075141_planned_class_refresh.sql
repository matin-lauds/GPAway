-- One slot per account across all devices. Keep this outside the student's
-- academic record so a check cannot advance its collaborative edit revision.
create table gpaway_internal.planned_refresh (
  user_id uuid primary key references auth.users(id) on delete cascade,
  checked_at timestamptz not null
);
alter table gpaway_internal.planned_refresh enable row level security;
revoke all on table gpaway_internal.planned_refresh from public, anon, authenticated;

create function gpaway_internal.claim_planned_refresh()
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or public.gpaway_session_allowed() is not true
    or public.gpaway_is_suspended() is not false then
    return false;
  end if;
  insert into gpaway_internal.planned_refresh as r (user_id, checked_at)
    values (uid, statement_timestamp())
  on conflict (user_id) do update set checked_at = excluded.checked_at
    where r.checked_at <= excluded.checked_at - interval '24 hours';
  return found;
end
$$;
revoke all on function gpaway_internal.claim_planned_refresh() from public, anon;
grant execute on function gpaway_internal.claim_planned_refresh() to authenticated;

create function public.gpaway_claim_planned_refresh()
returns boolean language sql volatile security invoker set search_path='' as $$
  select gpaway_internal.claim_planned_refresh();
$$;
revoke all on function public.gpaway_claim_planned_refresh() from public, anon;
grant execute on function public.gpaway_claim_planned_refresh() to authenticated;

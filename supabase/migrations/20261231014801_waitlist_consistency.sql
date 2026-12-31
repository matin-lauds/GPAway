-- Keep four-argument status and first-join calls compatible. A stale client
-- must refresh before changing or cancelling an existing registration.
drop function public.gpaway_subscription_state(uuid,text,text,text);
create function public.gpaway_subscription_state(
  p_user uuid, p_action text, p_tier text, p_language text,
  p_expected_joined_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  current_tier text;
  pending_tier text;
  pending_since timestamptz;
begin
  if p_action in ('join','cancel') then
    perform pg_advisory_xact_lock(hashtextextended(p_user::text,41));
  end if;
  select coalesce((select tier from public.gpaway_subscriptions
    where user_id=p_user and expires_at>now()),'free') into current_tier;
  if p_action='join' then
    if current_tier='pro' or current_tier=p_tier then return jsonb_build_object('error','already_included'); end if;
    select tier,joined_at into pending_tier,pending_since from public.gpaway_subscription_waitlist
      where user_id=p_user and status='waiting' for update;
    if pending_tier is distinct from p_tier and pending_since is distinct from p_expected_joined_at then
      return jsonb_build_object('error','waitlist_changed');
    end if;
    insert into public.gpaway_subscription_waitlist as w(user_id,tier,language)
      values(p_user,p_tier,p_language)
      on conflict(user_id) do update set tier=excluded.tier,language=excluded.language,
        joined_at=greatest(clock_timestamp(),w.joined_at + interval '1 microsecond'),status='waiting'
      where w.tier<>excluded.tier or w.status<>'waiting';
  elsif p_action='cancel' then
    update public.gpaway_subscription_waitlist set status='cancelled'
      where user_id=p_user and tier=p_tier and joined_at=p_expected_joined_at and status='waiting';
    if not found then return jsonb_build_object('error','waitlist_changed'); end if;
  elsif p_action is distinct from 'status' then raise exception 'Invalid action';
  end if;
  return jsonb_build_object(
    'waitlist',(select to_jsonb(r) from (select tier,language,joined_at,status
      from public.gpaway_subscription_waitlist where user_id=p_user) r),
    'current',current_tier,
    'allowances',(select jsonb_object_agg(p.tier,to_jsonb(p)-'tier') from public.gpaway_plan_allowances() p));
end $$;
revoke all on function public.gpaway_subscription_state(uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.gpaway_subscription_state(uuid,text,text,text,timestamptz) to service_role;

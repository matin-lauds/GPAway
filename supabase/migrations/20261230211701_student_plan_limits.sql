-- Read live admin settings. Never ship operational token limits in plan
-- responses. Only advertise an exact multiple when both windows agree.
create function public.gpaway_plan_allowances()
returns table(tier text, multiple integer, years integer)
language sql stable security invoker set search_path='' as $$
  select p.tier,case when l.free>0 and l.monthly_free>0
    and p.daily%nullif(l.free,0)=0 and p.monthly%nullif(l.monthly_free,0)=0
    and p.daily/nullif(l.free,0)=p.monthly/nullif(l.monthly_free,0) and p.daily>0 then p.daily/nullif(l.free,0) end,
    p.years
  from public.gpaway_token_limits l cross join lateral (values
    ('free',l.free,l.monthly_free,0),
    ('plus',l.plus,l.monthly_plus,2),
    ('pro',l.pro,l.monthly_pro,4)
  ) p(tier,daily,monthly,years) where l.singleton;
$$;
revoke all on function public.gpaway_plan_allowances() from public,anon,authenticated;
grant execute on function public.gpaway_plan_allowances() to service_role;

-- Membership remains a preview. Joining cannot activate or extend a plan.
create or replace function public.gpaway_subscription_state(p_user uuid,p_action text,p_tier text,p_language text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  current_tier text;
begin
  if p_action in ('join','cancel') then
    perform pg_advisory_xact_lock(hashtextextended(p_user::text,41));
  end if;
  select coalesce((select tier from public.gpaway_subscriptions
    where user_id=p_user and expires_at>now()),'free') into current_tier;
  if p_action='join' then
    if current_tier='pro' or current_tier=p_tier then return jsonb_build_object('error','already_included'); end if;
    insert into public.gpaway_subscription_waitlist as w(user_id,tier,language)
      values(p_user,p_tier,p_language)
      on conflict(user_id) do update set tier=excluded.tier,language=excluded.language,
        joined_at=clock_timestamp(),status='waiting'
      where w.tier<>excluded.tier or w.status<>'waiting';
  elsif p_action='cancel' then
    update public.gpaway_subscription_waitlist set status='cancelled'
      where user_id=p_user and status='waiting';
  elsif p_action is distinct from 'status' then raise exception 'Invalid action';
  end if;
  return jsonb_build_object(
    'waitlist',(select to_jsonb(r) from (select tier,language,joined_at,status
      from public.gpaway_subscription_waitlist where user_id=p_user) r),
    'current',current_tier,
    'allowances',(select jsonb_object_agg(p.tier,to_jsonb(p)-'tier') from public.gpaway_plan_allowances() p));
end $$;
revoke all on function public.gpaway_subscription_state(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.gpaway_subscription_state(uuid,text,text,text) to service_role;

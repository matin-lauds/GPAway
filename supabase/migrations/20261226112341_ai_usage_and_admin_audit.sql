-- 在原额度事务内给服务端返回日、月余额的较小值。延长独占预留至请求超时后，限制短时重复调用。
CREATE OR REPLACE FUNCTION public.gpaway_analysis_quota(p_user uuid, p_action text, p_request uuid, p_tokens integer, p_model text DEFAULT 'flash'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := (now() at time zone 'Asia/Shanghai')::date;
  entry public.gpaway_analysis_usage%rowtype;
  quota_row public.gpaway_analysis_quotas%rowtype;
  v_sub_tier text := null;
  v_unlimited boolean := false;
  v_limit integer;
  v_used bigint;
  month_limit integer;
  next_day timestamptz;
  next_month timestamptz;
  cutoff timestamptz;
  month_used bigint;
  v_is_pro boolean := (coalesce(p_model, 'flash') = 'pro');
  result text := 'ok';
begin
  select s.tier into v_sub_tier
    from public.gpaway_subscriptions s
    where s.user_id = p_user and s.expires_at > now();

  select * into quota_row from public.gpaway_analysis_quotas where user_id=p_user;
  v_unlimited := coalesce(quota_row.unlimited,false);
  if not v_unlimited then
    v_limit := coalesce(quota_row.daily_limit,public.gpaway_token_default(v_sub_tier));
  end if;

  if p_action = 'status' then
    select * into entry from public.gpaway_analysis_usage where user_id=p_user;
  else
    if p_request is null or p_action is null or p_action not in ('reserve','finish','cancel') then
      raise exception 'Invalid action';
    end if;
    insert into public.gpaway_analysis_usage(user_id,day_key) values(p_user,today) on conflict do nothing;
    select * into strict entry from public.gpaway_analysis_usage where user_id=p_user for update;
  end if;

  select case v_sub_tier when 'plus' then monthly_plus when 'pro' then monthly_pro else monthly_free end,reset_at
    into strict month_limit,cutoff from public.gpaway_token_limits;
  select coalesce(sum(tokens) filter(where day_end>now()),0),max(day_end) filter(where day_end>now()),
         coalesce(sum(tokens) filter(where month_end>now()),0),max(month_end) filter(where month_end>now())
    into v_used,next_day,month_used,next_month
    from public.gpaway_token_charges where user_id=p_user and charged_at>now()-interval '720 hours'
      and (cutoff is null or charged_at>cutoff);

  if p_action = 'status' then
    null;
  elsif p_action = 'reserve' then
    if entry.day_key <> today then
      entry.used := 0;
      entry.pro_used := 0;
      entry.day_key := today;
    end if;
    if not v_unlimited and (v_used >= v_limit or month_used >= month_limit) then
      result := 'limit';
    elsif (select count(*) from public.gpaway_token_charges
            where user_id=p_user and charged_at>now()-interval '1 minute')>=10 then
      result := 'limit';
    elsif entry.expires_at > now() then
      result := 'busy';
    else
      entry.reservation := p_request;
      entry.expires_at := now() + interval '330 seconds';
    end if;
  elsif entry.reservation is distinct from p_request or entry.expires_at <= now() then
    result := 'expired';
  else
    if p_action = 'finish' then
      if p_tokens is null or p_tokens <= 0 then raise exception 'Missing token usage'; end if;
      delete from public.gpaway_token_charges where user_id=p_user and charged_at <= now()-interval '720 hours';
      next_day := coalesce(next_day,now()+interval '24 hours');
      next_month := coalesce(next_month,now()+interval '720 hours');
      insert into public.gpaway_token_charges(request_id,user_id,tokens,day_end,month_end)
        values(p_request,p_user,p_tokens,next_day,next_month);
      v_used := v_used + p_tokens;
      month_used := month_used + p_tokens;
      if v_is_pro then
        entry.pro_used := entry.pro_used + 1;
      else
        entry.used := entry.used + 1;
      end if;
    end if;
    entry.reservation := null;
    entry.expires_at := null;
  end if;

  if p_action <> 'status' then
    update public.gpaway_analysis_usage
    set day_key = entry.day_key,
        used = entry.used,
        pro_used = entry.pro_used,
        reservation = entry.reservation,
        expires_at = entry.expires_at
    where user_id = p_user;

  end if;
  return jsonb_build_object(
    'busy',coalesce(entry.expires_at > now(),false),
    'monthlyPercent',case when v_unlimited then 100 when month_limit=0 then 0
      when month_used>=month_limit then 0
      else greatest(0.1,floor(1000.0*(month_limit-month_used)/month_limit)/10) end,
    'dailyRestoreAt',case when not v_unlimited and v_limit>0 then next_day end,
    'monthlyRestoreAt',case when not v_unlimited and month_limit>0 then next_month end,
    'status', result,
    'tier', coalesce(v_sub_tier, 'free'),
    'unlimited', v_unlimited,
    'limit', v_limit,
    'used', v_used,
    'availableTokens',case when v_unlimited then null else greatest(0,least(v_limit-v_used,month_limit-month_used)) end,
    'remaining', case when v_unlimited then null else greatest(0, v_limit - v_used) end
  );
end $function$;
revoke all on function public.gpaway_analysis_quota(uuid,text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.gpaway_analysis_quota(uuid,text,uuid,integer,text) to service_role;

-- 只记录管理员、操作类别、可选目标标识与时间，不复制请求体。
create table public.gpaway_admin_action_log(
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  action text not null check(action ~ '^[a-z0-9_-]{1,72}$'),
  target_id uuid,
  created_at timestamptz not null default now()
);
alter table public.gpaway_admin_action_log enable row level security;
revoke all on public.gpaway_admin_action_log from public,anon,authenticated,service_role;
grant insert on public.gpaway_admin_action_log to service_role;

-- 删除账号时保留汇总计量，解除与已删除用户、会话的关联。
create or replace function gpaway_internal.detach_usage()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.gpaway_ai_budget_ledger set user_id=null where user_id=old.id;
  update public.gpaway_ai_quality set session_id=null where session_id in
    (select id from public.gpaway_ai_sessions where user_id=old.id);
  return old;
end $$;
revoke all on function gpaway_internal.detach_usage() from public,anon,authenticated;
create trigger gpaway_detach_usage before delete on auth.users
for each row execute function gpaway_internal.detach_usage();
notify pgrst,'reload schema';

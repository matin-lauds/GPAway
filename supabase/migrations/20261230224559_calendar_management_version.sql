-- A hidden revision for subscription management, independent of the public feed URL.
-- Pausing a semester must invalidate older forms without breaking calendar clients.
alter table public.gpaway_calendar_subscriptions
  add column edit_version uuid not null default gen_random_uuid();

create or replace function public.gpaway_manage_calendar(
  p_user uuid, p_action text, p_expected uuid default null,
  p_term text default null, p_revision bigint default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  allowance record;
  account_rev bigint;
  deadline timestamptz;
  expired boolean;
  upgrade boolean;
  active public.gpaway_calendar_subscriptions%rowtype;
  terms jsonb;
begin
  if p_action is null or p_action not in ('list','open','extend','rotate','revoke','pause','resume','auto','remove')
    then raise exception 'Invalid calendar operation'; end if;
  -- Serialize activations and resets, including the first link.
  if p_action <> 'list' then
    perform pg_advisory_xact_lock(hashtextextended(p_user::text, 610));
  end if;
  select p.* into strict allowance from public.gpaway_plan_allowances() p
    where p.tier = coalesce((select s.tier from public.gpaway_subscriptions s
      where s.user_id=p_user and s.expires_at>now()),'free');
  select a.revision, coalesce(a.state->'termPlans','{}'::jsonb) into account_rev, terms
    from public.gpaway_account_state a where a.user_id = p_user;
  if account_rev is null then return jsonb_build_object('error','no_state'); end if;
  select * into active from public.gpaway_calendar_subscriptions s where s.user_id=p_user;
  expired := coalesce(active.valid_until<=now(),false);
  upgrade := (active.issued_tier='free' and allowance.years>0) or (active.issued_tier='plus' and allowance.tier='pro');
  if p_action <> 'list' and p_expected is distinct from active.edit_version
    then return jsonb_build_object('error','conflict'); end if;
  if p_action in ('open','extend','pause','resume','auto','remove') and public.gpaway_calendar_term_end(p_term) is null
    then return jsonb_build_object('error','invalid_term'); end if;
  if p_action in ('open','extend') then
    if account_rev is distinct from p_revision then return jsonb_build_object('error','conflict'); end if;
    if p_action='extend' and (active.user_id is null or not upgrade or expired) then
      return jsonb_build_object('error','conflict');
    end if;
    if expired and allowance.years=0 then return jsonb_build_object('error','expired'); end if;
    if active.user_id is null or expired or p_action='extend' then
      deadline := case when allowance.years>0 then now()+make_interval(years=>allowance.years)
        else public.gpaway_calendar_term_end(p_term) end;
      if deadline<=now() or (allowance.years=0 and deadline>now()+interval '18 months') then
        return jsonb_build_object('error','invalid_term');
      end if;
      insert into public.gpaway_calendar_subscriptions(user_id,issued_tier,first_term,valid_until)
        values(p_user,allowance.tier,p_term,deadline)
        on conflict(user_id) do update set
          edit_version=excluded.edit_version,issued_tier=excluded.issued_tier,first_term=excluded.first_term,
          activated_at=excluded.activated_at,valid_until=excluded.valid_until,
          id=case when expired then excluded.id else coalesce(active.id,excluded.id) end;
    elsif active.id is null then
      update public.gpaway_calendar_subscriptions set id=gen_random_uuid(),edit_version=gen_random_uuid() where user_id=p_user;
    end if;
  elsif p_action<>'list' then
    if active.id is null then return jsonb_build_object('error','conflict'); end if;
    if p_action='revoke' then
      update public.gpaway_calendar_subscriptions set id=null,edit_version=gen_random_uuid(),overrides='{}'::jsonb where user_id=p_user;
    elsif expired then return jsonb_build_object('error','expired');
    elsif p_action='rotate' then
      update public.gpaway_calendar_subscriptions set id=gen_random_uuid(),edit_version=gen_random_uuid() where user_id=p_user;
    else
      if active.issued_tier='free' and p_term<>active.first_term then return jsonb_build_object('error','invalid_term'); end if;
      update public.gpaway_calendar_subscriptions
        set edit_version=gen_random_uuid(),overrides=case when p_action='auto' then overrides-p_term
          when p_action='remove' then jsonb_set(overrides,array[p_term],'"removed"'::jsonb)
          else jsonb_set(overrides,array[p_term],to_jsonb(p_action='resume')) end
        where user_id=p_user;
    end if;
  end if;
  select * into active from public.gpaway_calendar_subscriptions s where s.user_id=p_user;
  return jsonb_build_object(
    'tier',allowance.tier,'years',allowance.years,'id',active.id,'editVersion',active.edit_version,'overrides',active.overrides,
    'issuedTier',active.issued_tier,'firstTerm',active.first_term,
    'validUntil',active.valid_until,'expired',coalesce(active.valid_until<=now(),false),
    'termPlans',terms,'revision',account_rev);
end;
$$;

revoke all on function public.gpaway_manage_calendar(uuid,text,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.gpaway_manage_calendar(uuid,text,uuid,text,bigint) to service_role;

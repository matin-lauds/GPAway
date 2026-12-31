-- One revocable calendar URL per account. Revoking removes the random ID
-- and all term preferences, retaining only the original entitlement and expiry.
create table public.gpaway_calendar_subscriptions (
  user_id uuid primary key references public.gpaway_account_state(user_id) on delete cascade,
  id uuid unique default gen_random_uuid(),
  issued_tier text not null check (issued_tier in ('free','plus','pro')),
  first_term text not null check (first_term ~ '^20[0-9]{2}(FA|SP|WI|SU|S1|S2)W?$'),
  activated_at timestamptz not null default now(),
  valid_until timestamptz not null check (valid_until > activated_at),
  overrides jsonb not null default '{}'::jsonb check (jsonb_typeof(overrides) = 'object')
);

alter table public.gpaway_calendar_subscriptions enable row level security;
revoke all on public.gpaway_calendar_subscriptions from public, anon, authenticated;
grant select, insert, update on public.gpaway_calendar_subscriptions to service_role;
create policy "Links are server managed" on public.gpaway_calendar_subscriptions
  as restrictive for all to anon, authenticated using (false) with check (false);
-- Never trust editable dates to extend a free link. The deadline is exclusive,
-- at local midnight after the semester's last month.
create function public.gpaway_calendar_term_end(p_term text)
returns timestamptz language sql stable strict security invoker set search_path='' as $$
  select make_timestamptz(left(p_term,4)::integer + (substring(p_term,5,2)='FA')::integer,
      case substring(p_term,5,2) when 'FA' then 1 when 'WI' then 3 when 'SP' then 7 else 9 end,
      1,0,0,0,case when right(p_term,1)='W' then 'Asia/Shanghai' else 'America/New_York' end)
    where p_term ~ '^20[0-9]{2}(FA|SP|WI|SU|S1|S2)W?$';
$$;

-- Only the authenticated API dispatches management commands. Authorization and
-- expiration checks are independent of the client and of untrusted profile JSON.
create function public.gpaway_manage_calendar(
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
  if p_action <> 'list' and p_expected is distinct from active.id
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
          issued_tier=excluded.issued_tier,first_term=excluded.first_term,
          activated_at=excluded.activated_at,valid_until=excluded.valid_until,
          id=case when expired then excluded.id else coalesce(active.id,excluded.id) end;
    elsif active.id is null then
      update public.gpaway_calendar_subscriptions set id=gen_random_uuid() where user_id=p_user;
    end if;
  elsif p_action<>'list' then
    if active.id is null then return jsonb_build_object('error','conflict'); end if;
    if p_action='revoke' then
      update public.gpaway_calendar_subscriptions set id=null,overrides='{}'::jsonb where user_id=p_user;
    elsif expired then return jsonb_build_object('error','expired');
    elsif p_action='rotate' then
      update public.gpaway_calendar_subscriptions set id=gen_random_uuid() where user_id=p_user;
    else
      if active.issued_tier='free' and p_term<>active.first_term then return jsonb_build_object('error','invalid_term'); end if;
      update public.gpaway_calendar_subscriptions
        set overrides=case when p_action='auto' then overrides-p_term
          when p_action='remove' then jsonb_set(overrides,array[p_term],'"removed"'::jsonb)
          else jsonb_set(overrides,array[p_term],to_jsonb(p_action='resume')) end
        where user_id=p_user;
    end if;
  end if;
  select * into active from public.gpaway_calendar_subscriptions s where s.user_id=p_user;
  return jsonb_build_object(
    'tier',allowance.tier,'years',allowance.years,'id',active.id,'overrides',active.overrides,
    'issuedTier',active.issued_tier,'firstTerm',active.first_term,
    'validUntil',active.valid_until,'expired',coalesce(active.valid_until<=now(),false),
    'termPlans',terms,'revision',account_rev);
end;
$$;

-- The feed cannot fetch the rest of the academic record. A cleared calendar
-- remains a valid empty feed so clients can remove previously scheduled events.
create function public.gpaway_read_calendar(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'revision',a.revision,'updatedAt',a.updated_at,'termPlans',a.state->'termPlans',
    'issuedTier',s.issued_tier,'firstTerm',s.first_term,'overrides',s.overrides
  ) from public.gpaway_calendar_subscriptions s
    join public.gpaway_account_state a on a.user_id = s.user_id
    where s.id=p_id and s.valid_until>now() and not exists (
      select 1 from public.gpaway_account_suspensions b where b.user_id=s.user_id and b.released_at is null
    );
$$;

revoke all on function public.gpaway_calendar_term_end(text),
  public.gpaway_manage_calendar(uuid,text,uuid,text,bigint), public.gpaway_read_calendar(uuid)
  from public, anon, authenticated;
grant execute on function public.gpaway_calendar_term_end(text),
  public.gpaway_manage_calendar(uuid,text,uuid,text,bigint), public.gpaway_read_calendar(uuid) to service_role;

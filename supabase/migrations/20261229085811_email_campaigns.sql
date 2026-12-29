-- Consent belongs to a verified mailbox on one account. A new grant invalidates older opt-out links.
create table public.gpaway_mail_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  address_fingerprint text not null,
  subscribed boolean not null,
  grant_id uuid not null default gen_random_uuid() unique,
  granted_at timestamptz,
  changed_at timestamptz not null default now(),
  source text not null check (source in ('agreement','portal','unsubscribe')),
  notice_version text not null default 'updates-2026-12'
);

-- The browser supplies content only. Recipient addresses are resolved by the service at handoff.
create table public.gpaway_mail_campaigns (
  id uuid primary key,
  admin_id uuid not null references public.gpaway_admins(id) on delete cascade,
  content jsonb not null check (jsonb_typeof(content)='object' and content->>'kind' in ('updates','service')),
  revision integer not null default 1 check (revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  stopped_at timestamptz,
  test_at timestamptz,
  selected_only boolean not null default false,
  audience_size integer not null default 0,
  check (stopped_at is null or started_at is not null)
);
create index gpaway_campaigns_admin_time on public.gpaway_mail_campaigns(admin_id,updated_at desc,id);
create table public.gpaway_mail_picks (
  campaign_id uuid not null references public.gpaway_mail_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(campaign_id,user_id)
);
create index gpaway_mail_picks_user on public.gpaway_mail_picks(user_id);
alter table public.gpaway_mail_picks enable row level security;
revoke all on public.gpaway_mail_picks from public,anon,authenticated,service_role;
grant select on public.gpaway_mail_picks to service_role;
create table public.gpaway_mail_recipients (
  campaign_id uuid not null references public.gpaway_mail_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null,
  state text not null default 'pending' check (state in ('pending','sending','accepted','rejected','unknown','skipped')),
  attempt_id uuid,
  updated_at timestamptz not null default now(),
  provider_id text,
  error_code text,
  primary key(campaign_id,user_id)
);
create index gpaway_mail_recipients_user on public.gpaway_mail_recipients(user_id);
create index gpaway_mail_recipients_pending on public.gpaway_mail_recipients(campaign_id,user_id) where state='pending';
alter table public.gpaway_mail_preferences enable row level security;
alter table public.gpaway_mail_campaigns enable row level security;
alter table public.gpaway_mail_recipients enable row level security;
revoke all on public.gpaway_mail_preferences,public.gpaway_mail_campaigns,public.gpaway_mail_recipients from public,anon,authenticated,service_role;
grant select on public.gpaway_mail_preferences to service_role;
grant select,insert,update,delete on public.gpaway_mail_campaigns to service_role;
grant select,update on public.gpaway_mail_recipients to service_role;

create function public.gpaway_mail_preference(p_user uuid,p_address text,p_choice boolean,p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  fingerprint text;
  pref public.gpaway_mail_preferences%rowtype;
begin
  select encode(sha256(convert_to(u.id::text||':'||lower(btrim(u.email)),'UTF8')),'hex') into fingerprint
  from auth.users u where u.id=p_user and u.deleted_at is null and u.email_confirmed_at is not null
    and lower(btrim(u.email))=lower(btrim(p_address)) and u.email<>'' for share;
  if not found then return jsonb_build_object('error','unverified'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,8421));
  select * into pref from public.gpaway_mail_preferences where user_id=p_user for update;
  if p_choice is not null then
    if p_source is null or p_source not in ('agreement','portal') then raise exception 'Invalid preference source'; end if;
    -- A returning user who revoked in the portal cannot be re-enrolled by an agreement retry.
    if p_source='portal' or p_choice=false or pref.user_id is null or pref.address_fingerprint<>fingerprint then
      if pref.user_id is null or pref.subscribed<>p_choice or pref.address_fingerprint<>fingerprint then
        insert into public.gpaway_mail_preferences(user_id,address_fingerprint,subscribed,source,granted_at)
        values(p_user,fingerprint,p_choice,p_source,case when p_choice then now() end)
        on conflict(user_id) do update set address_fingerprint=excluded.address_fingerprint,
          subscribed=excluded.subscribed,source=excluded.source,changed_at=now(),grant_id=gen_random_uuid(),
          granted_at=case when p_choice then now() when gpaway_mail_preferences.address_fingerprint=fingerprint
            then gpaway_mail_preferences.granted_at end
        returning * into pref;
      end if;
    end if;
  end if;
  if pref.user_id is null or pref.address_fingerprint<>fingerprint then
    return jsonb_build_object('subscribed',false,'decided',false);
  end if;
  return jsonb_build_object('subscribed',pref.subscribed,'decided',true,'changedAt',pref.changed_at,
    'grantedAt',pref.granted_at,'source',pref.source,'version',pref.notice_version);
end $$;

create function public.gpaway_mail_unsubscribe(p_grant uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.gpaway_mail_preferences set subscribed=false,source='unsubscribe',changed_at=now()
    where grant_id=p_grant and subscribed;
  return true;
end $$;

create function public.gpaway_mail_targets(p_kind text,p_user uuid default null)
returns table(user_id uuid,address text,fingerprint text,grant_id uuid)
language sql stable security definer set search_path = '' as $$
  select u.id,lower(btrim(u.email)),
    encode(sha256(convert_to(u.id::text||':'||lower(btrim(u.email))||':'||coalesce(m.grant_id::text,''),'UTF8')),'hex'),
    m.grant_id
  from auth.users u
  left join public.gpaway_mail_preferences m on p_kind='updates' and m.user_id=u.id and m.subscribed
    and m.address_fingerprint=encode(sha256(convert_to(u.id::text||':'||lower(btrim(u.email)),'UTF8')),'hex')
  where (p_user is null or u.id=p_user) and (p_kind='service' or (p_kind='updates' and m.user_id is not null))
    and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_anonymous,false)
    and (u.banned_until is null or u.banned_until<=now()) and length(u.email)<=320
    and u.email ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
    and not coalesce(u.raw_app_meta_data->>'gpaway_qa_id'=u.id::text,false)
    and not exists(select 1 from public.gpaway_account_suspensions s where s.user_id=u.id and s.released_at is null)
    and not exists(select 1 from auth.users prior where lower(prior.email)=lower(u.email) and prior.id<u.id
      and prior.deleted_at is null and prior.email_confirmed_at is not null)
$$;

create function public.gpaway_mail_audience(p_selected uuid[] default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(k,jsonb_build_object('count',n,'fingerprint',stamp))
  from (values ('updates'),('service')) kinds(k)
  cross join lateral (
    select count(*) n,encode(sha256(convert_to(coalesce(string_agg(t.fingerprint,',' order by t.user_id),''),'UTF8')),'hex') stamp
    from public.gpaway_mail_targets(k) t where p_selected is null or t.user_id=any(p_selected)
  ) tally
$$;

-- Inspect exactly the set being committed, even if subscribers change between preview and send.
create function public.gpaway_mail_start(p_admin uuid,p_id uuid,p_revision integer,p_kind text,p_fingerprint text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job public.gpaway_mail_campaigns%rowtype;
  total integer;
  stamp text;
begin
  select * into job from public.gpaway_mail_campaigns where id=p_id and admin_id=p_admin for update;
  if not found or job.revision is distinct from p_revision or job.content->>'kind' is distinct from p_kind
    or job.started_at is not null then return jsonb_build_object('error','changed'); end if;
  insert into public.gpaway_mail_recipients(campaign_id,user_id,fingerprint)
    select p_id,t.user_id,t.fingerprint from public.gpaway_mail_targets(p_kind) t
    where not job.selected_only or exists(select 1 from public.gpaway_mail_picks p where p.campaign_id=p_id and p.user_id=t.user_id);
  select count(*),encode(sha256(convert_to(coalesce(string_agg(fingerprint,',' order by user_id),''),'UTF8')),'hex')
    into total,stamp from public.gpaway_mail_recipients where campaign_id=p_id;
  if total=0 or stamp is distinct from p_fingerprint or (job.selected_only and total<>(select count(*) from public.gpaway_mail_picks where campaign_id=p_id)) then
    delete from public.gpaway_mail_recipients where campaign_id=p_id;
    return jsonb_build_object('error',case when total=0 then 'empty' else 'audience_changed' end);
  end if;
  update public.gpaway_mail_campaigns set started_at=now(),updated_at=now(),audience_size=total,revision=revision+1 where id=p_id;
  return jsonb_build_object('size',total);
end $$;

-- Only a single pending recipient is released for each provider call. Lost responses are never replayed.
create function public.gpaway_mail_claim(p_admin uuid,p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job public.gpaway_mail_campaigns%rowtype;
  recipient public.gpaway_mail_recipients%rowtype;
  target record;
  ticket uuid;
begin
  select * into job from public.gpaway_mail_campaigns where id=p_id and admin_id=p_admin
    and started_at is not null and stopped_at is null for update;
  if not found then return '{}'::jsonb; end if;
  for recipient in select * from public.gpaway_mail_recipients where campaign_id=p_id and state='pending'
      order by user_id limit 100 for update skip locked
  loop
    select * into target from public.gpaway_mail_targets(job.content->>'kind',recipient.user_id);
    if not found or target.fingerprint is distinct from recipient.fingerprint then
      update public.gpaway_mail_recipients set state='skipped',updated_at=now()
        where campaign_id=p_id and user_id=recipient.user_id;
    else
      ticket:=gen_random_uuid();
      update public.gpaway_mail_recipients set state='sending',attempt_id=ticket,updated_at=now()
        where campaign_id=p_id and user_id=recipient.user_id;
      return jsonb_build_object('user',recipient.user_id,'to',target.address,'grant',target.grant_id,'attempt',ticket);
    end if;
  end loop;
  return '{}'::jsonb;
end $$;

create view public.gpaway_mail_overview with (security_invoker=true) as
  select c.id,c.admin_id,c.content,c.revision,c.created_at,c.updated_at,c.started_at,c.stopped_at,c.audience_size,c.selected_only,
    case when c.selected_only then array(select p.user_id from public.gpaway_mail_picks p where p.campaign_id=c.id order by p.user_id) end as selected_ids,
    count(*) filter(where r.state='accepted') accepted,
    count(*) filter(where r.state='rejected') rejected,
    count(*) filter(where r.state='unknown' or (r.state='sending' and r.updated_at<now()-interval '2 minutes')) uncertain,
    count(*) filter(where r.state='sending' and r.updated_at>=now()-interval '2 minutes') sending,
    count(*) filter(where r.state='pending' and c.stopped_at is null) pending,
    count(*) filter(where r.state='skipped' or (r.state='pending' and c.stopped_at is not null))
      + greatest(c.audience_size-count(r.user_id),0) skipped
  from public.gpaway_mail_campaigns c left join public.gpaway_mail_recipients r on r.campaign_id=c.id
  group by c.id;

revoke all on public.gpaway_mail_overview from public,anon,authenticated;
grant select on public.gpaway_mail_overview to service_role;
revoke all on function public.gpaway_mail_targets(text,uuid) from public,anon,authenticated,service_role;
revoke all on function public.gpaway_mail_preference(uuid,text,boolean,text),public.gpaway_mail_unsubscribe(uuid),
  public.gpaway_mail_audience(uuid[]),public.gpaway_mail_start(uuid,uuid,integer,text,text),
  public.gpaway_mail_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.gpaway_mail_preference(uuid,text,boolean,text),public.gpaway_mail_unsubscribe(uuid),
  public.gpaway_mail_audience(uuid[]),public.gpaway_mail_start(uuid,uuid,integer,text,text),
  public.gpaway_mail_claim(uuid,uuid) to service_role;

-- Lookup and draft selection never expose opt-out tokens, academic records or the delivery queue.
create function public.gpaway_mail_directory(p_query text,p_offset integer,p_selected uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  with members as (
    select t.user_id as id,t.address as email,left(coalesce(nullif(trim(u.raw_user_meta_data->>'gpaway_display_name'),''),
      nullif(trim(u.raw_user_meta_data->>'full_name'),''),split_part(t.address,'@',1)),64) as name,
      (m.user_id is not null) as subscribed
    from public.gpaway_mail_targets('service') t
    join auth.users u on u.id=t.user_id
    left join public.gpaway_mail_targets('updates') m on m.user_id=t.user_id
    where p_selected is null or t.user_id=any(p_selected)
  ), matches as (
    select * from members where strpos(lower(email||' '||name),lower(coalesce(p_query,'')))>0
    order by email,id offset greatest(p_offset,0) limit case when p_selected is null then 21 else 200 end
  )
  select coalesce(jsonb_agg(matches order by email,id),'[]'::jsonb) from matches
$$;

create function public.gpaway_mail_save(p_admin uuid,p_id uuid,p_revision integer,p_content jsonb,p_selected uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rev integer;
  allowed integer;
begin
  if p_selected is not null then
    select count(*) into allowed from public.gpaway_mail_targets(p_content->>'kind') t where t.user_id=any(p_selected);
    if cardinality(p_selected)>200 or allowed<>cardinality(p_selected) then
      return jsonb_build_object('error','audience_changed');
    end if;
  end if;
  if p_revision=0 then
    insert into public.gpaway_mail_campaigns(id,admin_id,content,selected_only)
      values(p_id,p_admin,p_content,p_selected is not null) on conflict(id) do nothing returning revision into rev;
  else
    update public.gpaway_mail_campaigns set content=p_content,updated_at=now(),revision=revision+1,
        selected_only=p_selected is not null
      where id=p_id and admin_id=p_admin and revision=p_revision and started_at is null returning revision into rev;
  end if;
  if rev is null then return jsonb_build_object('error','changed'); end if;
  delete from public.gpaway_mail_picks where campaign_id=p_id;
  insert into public.gpaway_mail_picks(campaign_id,user_id) select p_id,unnest(p_selected);
  return jsonb_build_object('revision',rev);
end $$;
revoke all on function public.gpaway_mail_directory(text,integer,uuid[]),
  public.gpaway_mail_save(uuid,uuid,integer,jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.gpaway_mail_directory(text,integer,uuid[]),
  public.gpaway_mail_save(uuid,uuid,integer,jsonb,uuid[]) to service_role;

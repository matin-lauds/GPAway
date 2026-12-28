-- Only the GPAway API can submit, moderate and publish changes. Never expose the review queue to the web client.
create table public.gpaway_course_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  section text not null check (section in ('guide','plan','minor')),
  context text not null check (length(context) between 1 and 180),
  course_code text not null default '' check (length(course_code) <= 64),
  message text not null check (length(btrim(message)) between 5 and 1500),
  language text not null check (language in ('zh','zh-Hant','en')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  review_note text not null default '' check (length(review_note) <= 300),
  reward_month date,
  reward_slot smallint check (reward_slot between 1 and 7),
  reward_tier text check (reward_tier in ('plus','pro')),
  reward_until timestamptz,
  mail_status text not null default 'none' check (mail_status in ('none','pending','sent','failed','unknown')),
  unique (user_id,reward_month,reward_slot),
  check ((status='pending') = (reviewed_at is null) and (status='pending') = (reviewed_by is null)),
  check ((status='approved') = (reward_month is not null)),
  check ((reward_slot is null or status='approved') and
    (reward_slot is null) = (reward_tier is null) and
    (reward_slot is null) = (reward_until is null) and
    (reward_slot is null) = (mail_status='none'))
);
create index gpaway_course_feedback_queue on public.gpaway_course_feedback(status,submitted_at desc,id);
create index gpaway_course_feedback_user_time on public.gpaway_course_feedback(user_id,submitted_at desc);
create index gpaway_course_feedback_reviewer on public.gpaway_course_feedback(reviewed_by) where reviewed_by is not null;

-- A revision is retained even when the current override is reset to the bundled course data.
create table public.gpaway_course_corrections (
  target text primary key check (length(target) between 3 and 280),
  fields jsonb not null check (jsonb_typeof(fields)='object' and octet_length(fields::text)<=24576),
  revision integer not null check (revision>0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid not null
);
create table public.gpaway_course_correction_history (
  target text not null references public.gpaway_course_corrections(target),
  revision integer not null,
  fields jsonb not null,
  updated_at timestamptz not null,
  updated_by uuid not null,
  primary key(target,revision)
);

alter table public.gpaway_course_feedback enable row level security;
alter table public.gpaway_course_corrections enable row level security;
alter table public.gpaway_course_correction_history enable row level security;
revoke all on public.gpaway_course_feedback, public.gpaway_course_corrections, public.gpaway_course_correction_history
  from public,anon,authenticated,service_role;
grant select,insert,update on public.gpaway_course_feedback, public.gpaway_course_corrections to service_role;
grant select,insert on public.gpaway_course_correction_history to service_role;

create function public.gpaway_submit_course_feedback(
  p_user uuid, p_section text, p_context text, p_code text, p_message text, p_language text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_id uuid;
  v_now timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 252));
  v_now := clock_timestamp();
  select id into v_id from public.gpaway_course_feedback
    where user_id=p_user and section=p_section and context=p_context and course_code=p_code
      and message=p_message and submitted_at>v_now-interval '24 hours' limit 1;
  if found then return jsonb_build_object('id',v_id,'duplicate',true); end if;
  if (select count(*)>=25 or count(*) filter (where submitted_at>v_now-interval '10 minutes')>=5
      from public.gpaway_course_feedback where user_id=p_user and submitted_at>v_now-interval '24 hours') then
    return jsonb_build_object('error','rate_limited');
  end if;
  insert into public.gpaway_course_feedback(user_id,section,context,course_code,message,language)
    values(p_user,p_section,p_context,p_code,p_message,p_language) returning id into v_id;
  return jsonb_build_object('id',v_id);
end;
$$;

-- Read the live membership and this month's count when the feedback dialog opens.
create function public.gpaway_course_reward_info(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'tier', coalesce((select tier from public.gpaway_subscriptions where user_id=p_user and expires_at>now()),'free'),
    'used', count(reward_slot),'limit',7)
  from public.gpaway_course_feedback where user_id=p_user
    and reward_month=date_trunc('month',now() at time zone 'Asia/Shanghai')::date;
$$;

-- Serialize approvals per recipient, not just per report. The unique slot is an independent hard cap.
create function public.gpaway_review_course_feedback(
  p_id uuid, p_admin uuid, p_decision text, p_note text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_row public.gpaway_course_feedback%rowtype;
  v_now timestamptz;
  v_month date;
  v_slot smallint;
  v_tier text;
  v_until timestamptz;
begin
  if p_admin is null or p_decision is null or p_decision not in ('approved','rejected') then
    return jsonb_build_object('error','invalid');
  end if;
  select * into v_row from public.gpaway_course_feedback where id=p_id for update;
  if not found then return jsonb_build_object('error','missing'); end if;
  if v_row.status<>'pending' then return jsonb_build_object('error','already_reviewed'); end if;
  if p_decision='approved' then
    perform pg_advisory_xact_lock(hashtextextended(v_row.user_id::text,41));
    v_now := clock_timestamp();
    v_month := date_trunc('month',v_now at time zone 'Asia/Shanghai')::date;
    select n into v_slot from generate_series(1,7) n where not exists (
      select 1 from public.gpaway_course_feedback where user_id=v_row.user_id and reward_month=v_month and reward_slot=n
    ) order by n limit 1;
    if v_slot is not null then
      -- A live Pro gets Pro. Never downgrade, overwrite a membership note or discard remaining time.
      insert into public.gpaway_subscriptions as s (user_id,tier,expires_at,updated_by,updated_at)
        values(v_row.user_id,'plus',v_now+interval '24 hours','course_feedback',v_now)
      on conflict(user_id) do update set
        tier=case when s.tier='pro' and s.expires_at>v_now then 'pro' else 'plus' end,
        expires_at=greatest(v_now,s.expires_at)+interval '24 hours',updated_at=v_now,updated_by='course_feedback'
      returning tier,expires_at into v_tier,v_until;
    end if;
  else
    v_now := clock_timestamp();
  end if;
  update public.gpaway_course_feedback set status=p_decision,reviewed_at=v_now,reviewed_by=p_admin,
    review_note=p_note,reward_month=v_month,reward_slot=v_slot,reward_tier=v_tier,reward_until=v_until,
    mail_status=case when v_slot is null then 'none' else 'pending' end
    where id=p_id;
  return jsonb_build_object('status',p_decision,'reward_slot',v_slot,'reward_tier',v_tier,'reward_until',v_until);
end;
$$;

-- Compare and swap prevents one editor from silently replacing another editor's work.
create function public.gpaway_save_course_correction(p_target text,p_fields jsonb,p_expected integer,p_admin uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_current public.gpaway_course_corrections%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_target,253));
  select * into v_current from public.gpaway_course_corrections where target=p_target;
  if coalesce(v_current.revision,0) is distinct from p_expected then
    return jsonb_build_object('error','conflict');
  end if;
  if coalesce(v_current.fields,'{}'::jsonb)=p_fields then
    return jsonb_build_object('revision',p_expected,'unchanged',true);
  end if;
  insert into public.gpaway_course_corrections(target,fields,revision,updated_by)
    values(p_target,p_fields,p_expected+1,p_admin)
  on conflict(target) do update set fields=excluded.fields,revision=excluded.revision,
    updated_at=excluded.updated_at,updated_by=excluded.updated_by
  returning * into v_current;
  insert into public.gpaway_course_correction_history(target,revision,fields,updated_at,updated_by)
    values(v_current.target,v_current.revision,v_current.fields,v_current.updated_at,v_current.updated_by);
  return jsonb_build_object('revision',v_current.revision);
end;
$$;

revoke all on function public.gpaway_submit_course_feedback(uuid,text,text,text,text,text),
  public.gpaway_course_reward_info(uuid), public.gpaway_review_course_feedback(uuid,uuid,text,text),
  public.gpaway_save_course_correction(text,jsonb,integer,uuid) from public,anon,authenticated;
grant execute on function public.gpaway_submit_course_feedback(uuid,text,text,text,text,text),
  public.gpaway_course_reward_info(uuid), public.gpaway_review_course_feedback(uuid,uuid,text,text),
  public.gpaway_save_course_correction(text,jsonb,integer,uuid) to service_role;

-- One account revision for the registration, active schedule and chat receipt.
-- Only the authenticated server route can supply a revalidated catalog change.
create function public.gpaway_schedule_change(
  p_user uuid, p_revision bigint, p_message uuid, p_index integer,
  p_card jsonb, p_change jsonb, p_undo uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  account public.gpaway_account_state;
  snapshot public.gpaway_ai_plan_snapshots;
  session_id uuid;
  current_card jsonb;
  receipt jsonb;
  term_key text;
  term_code text;
  old_values jsonb;
  allowed_fields text[] := array['registrations','termPlans','kwCourseMeta'];
begin
  if p_index is null or p_index not between 0 and 23 then return null; end if;
  select * into account from public.gpaway_account_state where user_id=p_user for update;
  if not found or account.revision is distinct from p_revision then return null; end if;

  select m.session_id, m.cards->p_index into session_id, current_card
  from public.gpaway_ai_messages m
  join public.gpaway_ai_sessions s on s.id=m.session_id and s.user_id=m.user_id
  where m.user_id=p_user and m.id=p_message and m.role='assistant'
    and not s.archived and s.deleted_at is null and (s.expires_at is null or s.expires_at>now())
  for update of m for share of s;
  if not found or current_card->>'type' is distinct from 'schedule_draft' then return null; end if;

  if p_undo is not null then
    select * into snapshot from public.gpaway_ai_plan_snapshots
    where user_id=p_user and message_id=p_message and id=p_undo and reverted_at is null
      and previous_revision+1=account.revision and applied_patch->>'version'='3'
      and applied_patch->>'index'=p_index::text and current_card->>'snapshotId'=p_undo::text
    for update;
    if not found then return null; end if;
    account.state := (account.state - allowed_fields) || snapshot.previous_state;
    receipt := snapshot.applied_patch->'card';
    update public.gpaway_ai_plan_snapshots set reverted_at=now(),previous_state='{}',applied_patch='{"version":3}'
      where id=snapshot.id and user_id=p_user;
  else
    term_key := p_change->>'key';
    term_code := p_change->'bucket'->>'termCode';
    if p_card is distinct from current_card or current_card->'confirmed' is distinct from 'false'::jsonb
      or coalesce(term_key,'') !~ '^[0-3]-(秋季|冬季|春季|夏季)$'
      or coalesce(term_code,'') !~ '^(20[0-9]{2}|[0-9]{2}/)(FA|SP|SU|S1|S2|WI|WB)(WZ|W)?$'
      or p_change->'bucket'->>'gpawayTermKey' is distinct from term_key
      or jsonb_typeof(p_change->'registrations') is distinct from 'array'
      or jsonb_typeof(p_change->'metadata') is distinct from 'object'
      or p_change->'card'->>'type' is distinct from 'schedule_draft'
      or p_change->'card'->>'termCode' is distinct from current_card->>'termCode'
      or not (p_change->'registrations' @> coalesce(account.state->'registrations'->term_key,'[]'::jsonb))
      then return null;
    end if;

    select coalesce(jsonb_object_agg(key,value),'{}') into old_values
      from jsonb_each(account.state) where key=any(allowed_fields);
    insert into public.gpaway_ai_plan_snapshots(user_id,session_id,message_id,previous_state,previous_revision,applied_patch)
    values(p_user,session_id,p_message,old_values,account.revision,
      jsonb_build_object('version',3,'index',p_index,'card',current_card)) returning * into snapshot;
    receipt := (p_change->'card') || jsonb_build_object('confirmed',true,'snapshotId',snapshot.id);
    account.state := account.state || jsonb_build_object(
      'registrations',coalesce(account.state->'registrations','{}') || jsonb_build_object(term_key,p_change->'registrations'),
      'termPlans',coalesce(account.state->'termPlans','{}') || jsonb_build_object(term_code,p_change->'bucket'),
      'kwCourseMeta',coalesce(account.state->'kwCourseMeta','{}') || (p_change->'metadata'));
  end if;

  update public.gpaway_account_state set state=account.state where user_id=p_user returning * into account;
  update public.gpaway_ai_messages set cards=jsonb_set(cards,array[p_index::text],receipt)
    where id=p_message and user_id=p_user;
  -- Older revisions cannot be undone. Drop their private copies.
  delete from public.gpaway_ai_plan_snapshots where user_id=p_user
    and applied_patch->>'version'='3' and previous_revision<account.revision-1;
  return jsonb_build_object('state',account.state,'revision',account.revision,
    'snapshotId',receipt->'snapshotId','card',receipt);
end;
$$;

revoke all on function public.gpaway_schedule_change(uuid,bigint,uuid,integer,jsonb,jsonb,uuid)
  from public,anon,authenticated;
grant execute on function public.gpaway_schedule_change(uuid,bigint,uuid,integer,jsonb,jsonb,uuid)
  to service_role;

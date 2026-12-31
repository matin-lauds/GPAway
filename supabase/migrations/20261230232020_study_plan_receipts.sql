-- Keep a study plan's selected courses and its conversation card in one
-- transaction. The API revalidates the original course codes and requirements.
create function public.gpaway_study_plan_change(
  p_user uuid, p_revision bigint, p_message uuid, p_index integer,
  p_card jsonb, p_terms jsonb, p_undo uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  account public.gpaway_account_state;
  snapshot public.gpaway_ai_plan_snapshots;
  chat uuid;
  original jsonb;
  receipt jsonb;
  registrations jsonb;
  previous jsonb;
  bucket jsonb;
  item jsonb;
  semester text;
begin
  if p_index is null or p_index not between 0 and 23 then return null; end if;
  select * into account from public.gpaway_account_state where user_id=p_user for update;
  if not found or account.revision is distinct from p_revision then return null; end if;

  select m.session_id,m.cards->p_index into chat,original
    from public.gpaway_ai_messages m
    join public.gpaway_ai_sessions s on s.id=m.session_id and s.user_id=m.user_id
    where m.user_id=p_user and m.id=p_message and m.role='assistant'
      and not s.archived and s.deleted_at is null and (s.expires_at is null or s.expires_at>now())
    for update of m for share of s;
  if not found or original->>'type' is distinct from 'plan_draft' then return null; end if;

  if p_undo is not null then
    select * into snapshot from public.gpaway_ai_plan_snapshots
      where user_id=p_user and message_id=p_message and session_id=chat and id=p_undo
        and reverted_at is null and previous_revision+1=account.revision
        and applied_patch->>'version'='4' and applied_patch->>'index'=p_index::text
        and original->>'snapshotId'=p_undo::text
      for update;
    if not found then return null; end if;
    account.state := (account.state - 'registrations') || snapshot.previous_state;
    receipt := snapshot.applied_patch->'card';
    update public.gpaway_ai_plan_snapshots set reverted_at=now(),previous_state='{}',applied_patch='{"version":4}'
      where user_id=p_user and id=p_undo;
  else
    if original is distinct from p_card or original->'confirmed' is distinct from 'false'::jsonb
      or jsonb_typeof(p_terms) is distinct from 'array' or jsonb_array_length(p_terms) not between 1 and 16
      then return null; end if;
    registrations := coalesce(account.state->'registrations','{}'::jsonb);
    if jsonb_typeof(registrations) is distinct from 'object' or jsonb_typeof(original->'terms') is distinct from 'array' then return null; end if;
    previous := case when account.state ? 'registrations' then jsonb_build_object('registrations',registrations)
      else '{}'::jsonb end;
    for bucket in select value from jsonb_array_elements(p_terms) loop
      semester := bucket->>'term';
      if coalesce(semester,'') !~ '^[0-3]-(秋季|冬季|春季|夏季)$'
        or jsonb_typeof(bucket->'courses') is distinct from 'array'
        or jsonb_array_length(bucket->'courses') not between 1 and 20 then return null; end if;
      if registrations ? semester and jsonb_typeof(registrations->semester) is distinct from 'array' then return null; end if;
      for item in select value from jsonb_array_elements(bucket->'courses') loop
        if jsonb_typeof(item->'code') is distinct from 'string' or trim(item->>'code')=''
          or (registrations->semester) ? (item->>'code')
          or (original->'terms' @> jsonb_build_array(jsonb_build_object(
            'term',semester,'courses',jsonb_build_array(jsonb_build_object('code',item->>'code'))))) is not true
          then return null; end if;
        registrations := jsonb_set(registrations,array[semester],
          coalesce(registrations->semester,'[]'::jsonb)||jsonb_build_array(item->>'code'));
      end loop;
    end loop;
    insert into public.gpaway_ai_plan_snapshots(user_id,session_id,message_id,previous_state,previous_revision,applied_patch)
      values(p_user,chat,p_message,previous,account.revision,
        jsonb_build_object('version',4,'index',p_index,'card',original)) returning * into snapshot;
    receipt := original || jsonb_build_object('terms',p_terms,'confirmed',true,'editable',false,'snapshotId',snapshot.id);
    account.state := jsonb_set(account.state,'{registrations}',registrations);
  end if;

  update public.gpaway_account_state set state=account.state where user_id=p_user returning * into account;
  update public.gpaway_ai_messages set cards=jsonb_set(cards,array[p_index::text],receipt)
    where id=p_message and user_id=p_user;
  delete from public.gpaway_ai_plan_snapshots where user_id=p_user and applied_patch->>'version'='4'
    and previous_revision<account.revision-1;
  return jsonb_build_object('state',account.state,'revision',account.revision,
    'snapshotId',receipt->'snapshotId','card',receipt);
end;
$$;

revoke all on function public.gpaway_study_plan_change(uuid,bigint,uuid,integer,jsonb,jsonb,uuid)
  from public,anon,authenticated;
grant execute on function public.gpaway_study_plan_change(uuid,bigint,uuid,integer,jsonb,jsonb,uuid)
  to service_role;

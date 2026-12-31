-- Portal opt-ins use the same locked revision check as agreement choices.
-- Never restore consent from an older tab or a delayed retry after withdrawal.
create or replace function public.gpaway_mail_preference(p_user uuid,p_address text,p_choice boolean,p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  fingerprint text;
  reviewed boolean:=false;
  expected text;
  pref public.gpaway_mail_preferences%rowtype;
begin
  select encode(sha256(convert_to(u.id::text||':'||lower(btrim(u.email)),'UTF8')),'hex') into fingerprint
  from auth.users u where u.id=p_user and u.deleted_at is null and u.email_confirmed_at is not null
    and lower(btrim(u.email))=lower(btrim(p_address)) and u.email<>'' for share;
  if not found then return jsonb_build_object('error','unverified'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,8421));
  select * into pref from public.gpaway_mail_preferences where user_id=p_user for update;
  if p_choice is not null then
    if p_source like 'agreement-r1:%' or p_source like 'portal-r1:%' then
      expected:=substring(p_source from position(':' in p_source)+1);
      p_source:=split_part(p_source,'-',1);
      if pref.user_id is null or pref.address_fingerprint<>fingerprint then
        if expected<>'new' then return jsonb_build_object('stale',true); end if;
      elsif expected='new' then
        return jsonb_build_object('stale',true);
      elsif pref.changed_at is distinct from expected::timestamptz then
        return jsonb_build_object('stale',true);
      end if;
      reviewed:=true;
    elsif p_source='portal' and p_choice then
      -- An older portal can still opt out, but must reload before opting back in.
      return jsonb_build_object('stale',true);
    end if;
    if p_source is null or p_source not in ('agreement','portal') then raise exception 'Invalid preference source'; end if;
    -- A returning user who revoked in the portal cannot be re-enrolled by an agreement retry.
    if reviewed or p_choice=false or pref.user_id is null or pref.address_fingerprint<>fingerprint then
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
revoke all on function public.gpaway_mail_preference(uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.gpaway_mail_preference(uuid,text,boolean,text) to service_role;

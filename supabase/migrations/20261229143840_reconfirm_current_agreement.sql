-- Deploy before the application; additive, compatible with every existing v2.1–v2.4 client.
-- v2.4-r1 binds to v2.4 content SHA256 d70bf06a6e023b51355eb63f8b1a6a152ef2a440c065f6ea07583be4b223b644.
-- No existing signatures or preferences are reset. Reverting the app does not require removing these records.
CREATE OR REPLACE FUNCTION public.gpaway_check_consent()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(new.terms_version, '') NOT IN ('v2.1', 'v2.2', 'v2.3', 'v2.4', 'v2.4-r1')
     OR new.privacy_version IS DISTINCT FROM new.terms_version THEN
    RAISE EXCEPTION 'Unsupported agreement version';
  END IF;
  RETURN new;
END $$;

create or replace function gpaway_internal.record_agreement_consent(
  p_terms_version text,
  p_privacy_version text,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_accepted_at timestamptz := now();
begin
  if v_uid is null or not public.gpaway_session_allowed() or public.gpaway_is_suspended() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if nullif(btrim(p_terms_version), '') is null or nullif(btrim(p_privacy_version), '') is null
    or length(p_terms_version)>128 or length(p_privacy_version)>128 then
    raise exception 'Agreement versions are required' using errcode = '22023';
  end if;

  -- v2.4-r1 is a new confirmation of the existing v2.4 text, not a policy revision.
  -- Keep both audit records immutable on retries, and retain the real v2.4 in Auth metadata.
  if p_terms_version='v2.4-r1' and p_privacy_version='v2.4-r1' then
    insert into public.gpaway_agreement_consents(user_id,terms_version,privacy_version,accepted_at,user_agent)
      values(v_uid,'v2.4','v2.4',v_accepted_at,left(coalesce(p_user_agent,''),512)),
            (v_uid,'v2.4-r1','v2.4-r1',v_accepted_at,left(coalesce(p_user_agent,''),512))
      on conflict(user_id,terms_version,privacy_version) do nothing;
    select accepted_at into v_accepted_at from public.gpaway_agreement_consents
      where user_id=v_uid and terms_version='v2.4' and privacy_version='v2.4';
    update auth.users set raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||jsonb_build_object(
      'gpaway_agreement','v2.4','gpaway_privacy_version','v2.4',
      'gpaway_agreement_accepted_at',to_char(v_accepted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      where id=v_uid;
    return jsonb_build_object('ok',true,'termsVersion','v2.4','privacyVersion','v2.4','confirmation','v2.4-r1');
  end if;

  insert into public.gpaway_agreement_consents (user_id, terms_version, privacy_version, accepted_at, user_agent)
  values (v_uid, btrim(p_terms_version), btrim(p_privacy_version), v_accepted_at, left(coalesce(p_user_agent, ''), 512))
  on conflict (user_id, terms_version, privacy_version) do update
    set accepted_at = excluded.accepted_at,
        user_agent = coalesce(excluded.user_agent, gpaway_agreement_consents.user_agent);

  update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
      'gpaway_agreement', btrim(p_terms_version),
      'gpaway_privacy_version', btrim(p_privacy_version),
      'gpaway_agreement_accepted_at', to_char(v_accepted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'termsVersion', btrim(p_terms_version),
    'privacyVersion', btrim(p_privacy_version),
    'acceptedAt', v_accepted_at
  );
end;
$$;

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
    -- Only the authenticated agreement UI sends an observed revision. A concurrent unsubscribe wins.
    if left(p_source,length('agreement-r1:'))='agreement-r1:' then
      expected:=substring(p_source from length('agreement-r1:')+1);
      if pref.user_id is null or pref.address_fingerprint<>fingerprint then
        if expected<>'new' then return jsonb_build_object('stale',true); end if;
      elsif expected='new' then
        return jsonb_build_object('stale',true);
      elsif pref.changed_at is distinct from expected::timestamptz then
        return jsonb_build_object('stale',true);
      end if;
      reviewed:=true;
      p_source:='agreement';
    end if;
    if p_source is null or p_source not in ('agreement','portal') then raise exception 'Invalid preference source'; end if;
    -- A returning user who revoked in the portal cannot be re-enrolled by an agreement retry.
    if reviewed or p_source='portal' or p_choice=false or pref.user_id is null or pref.address_fingerprint<>fingerprint then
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

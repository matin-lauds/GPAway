-- v2.5 agreement and separate cloud processing confirmation.
-- Static documents SHA-256 a6ecff20e886f67de000ab49070b3be95362597021a66540914647e551f15c01.
-- Preserve older clients and all recorded choices through a rolling update.
alter table public.gpaway_agreement_consents
  add column if not exists cloud_transfer_accepted_at timestamptz;

create or replace function public.gpaway_check_consent()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.terms_version, '') not in ('v2.1','v2.2','v2.3','v2.4','v2.4-r1','v2.5','v2.5-r1')
     or new.privacy_version is distinct from new.terms_version
     or (new.terms_version in ('v2.5','v2.5-r1') and new.cloud_transfer_accepted_at is null)
  then raise exception 'Unsupported or incomplete agreement version';
  end if;
  return new;
end $$;

create or replace function gpaway_internal.record_agreement_consent(
  p_terms_version text,
  p_privacy_version text,
  p_user_agent text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_at timestamptz := now();
  v_release text := btrim(p_terms_version);
  v_base text;
  v_transfer timestamptz;
begin
  if v_uid is null or public.gpaway_session_allowed() is not true
     or public.gpaway_is_suspended() is not false then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if v_release is null or v_release is distinct from btrim(p_privacy_version)
     or v_release not in ('v2.1','v2.2','v2.3','v2.4','v2.4-r1','v2.5-r1') then
    raise exception 'Agreement versions are required' using errcode='22023';
  end if;
  v_base := case v_release when 'v2.5-r1' then 'v2.5' when 'v2.4-r1' then 'v2.4' else v_release end;
  if v_release='v2.5-r1' then v_transfer:=v_at; end if;

  -- The new confirmation represents both mandatory checkboxes. Marketing preferences
  -- remain in their own table and cannot be changed by this function.
  insert into public.gpaway_agreement_consents
    (user_id,terms_version,privacy_version,accepted_at,user_agent,cloud_transfer_accepted_at)
  select v_uid, label, label, v_at, left(coalesce(p_user_agent,''),512), v_transfer
    from (select v_base as label union select v_release) as releases
  on conflict(user_id,terms_version,privacy_version) do nothing;
  select accepted_at into strict v_at from public.gpaway_agreement_consents
    where user_id=v_uid and terms_version=v_base and privacy_version=v_base;

  -- An old tab must not downgrade the current policy metadata.
  update auth.users set raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)
    ||jsonb_build_object('gpaway_agreement',v_base,'gpaway_privacy_version',v_base,
      'gpaway_agreement_accepted_at',to_char(v_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    where id=v_uid and coalesce(raw_user_meta_data->>'gpaway_agreement','') <= v_base;
  return jsonb_build_object('ok',true,'termsVersion',v_base,'privacyVersion',v_base,
    'confirmation',v_release,'acceptedAt',v_at);
end $$;

revoke execute on function public.gpaway_check_consent() from public, anon, authenticated;
revoke execute on function gpaway_internal.record_agreement_consent(text,text,text) from public, anon;
grant execute on function gpaway_internal.record_agreement_consent(text,text,text) to authenticated, service_role;

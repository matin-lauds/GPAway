-- 特权实现仅在未暴露的内部架构保留。既有 RLS 策略仍引用原函数，保留相同的会话和暂停语义。
alter function public.gpaway_session_allowed() set schema gpaway_internal;
alter function public.gpaway_is_suspended() set schema gpaway_internal;
grant usage on schema gpaway_internal to service_role;

-- 调用方只能检查自己的会话，不能以其他账号代查。
create function public.gpaway_session_allowed()
returns boolean language sql stable security invoker set search_path='' as $$
  select gpaway_internal.gpaway_session_allowed();
$$;

-- 对已撤销、尚未完成二次验证的会话不披露实际暂停状态。
create function public.gpaway_is_suspended()
returns boolean language sql stable security invoker set search_path='' as $$
  select not gpaway_internal.gpaway_session_allowed() or gpaway_internal.gpaway_is_suspended();
$$;
revoke all on function public.gpaway_session_allowed(),public.gpaway_is_suspended() from public,anon;
grant execute on function public.gpaway_session_allowed(),public.gpaway_is_suspended() to authenticated;

-- 协议写入同时修改受保护的 Auth 元数据，在此处重新验证会话，不依赖调用页面。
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
revoke all on function gpaway_internal.record_agreement_consent(text,text,text) from public,anon;
grant execute on function gpaway_internal.record_agreement_consent(text,text,text) to authenticated,service_role;

-- 维持客户端现有 RPC 名称、参数和返回格式，公开入口不提升权限。
create or replace function public.gpaway_record_agreement_consent(
  p_terms_version text, p_privacy_version text, p_user_agent text default null
) returns jsonb language sql security invoker set search_path='' as $$
  select gpaway_internal.record_agreement_consent(p_terms_version,p_privacy_version,p_user_agent);
$$;
revoke all on function public.gpaway_record_agreement_consent(text,text,text) from public,anon;
grant execute on function public.gpaway_record_agreement_consent(text,text,text) to authenticated,service_role;
notify pgrst,'reload schema';

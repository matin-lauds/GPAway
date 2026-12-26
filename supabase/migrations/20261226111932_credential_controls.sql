-- 每个会话仅有一张短期凭据变更许可，普通用户不能直接访问。
create table gpaway_internal.credential_permits(
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  permit uuid not null unique default gen_random_uuid(),
  purpose text not null check(purpose in ('password','email')),
  expires_at timestamptz not null default now()+interval '90 seconds'
);
alter table gpaway_internal.credential_permits enable row level security;
revoke all on gpaway_internal.credential_permits from public,anon,authenticated;
alter table public.gpaway_session_proofs add column if not exists proof_kind text not null default 'legacy';

-- 改密必须有最近的密码或邮箱验证；已绑定的用户还要有本次会话的近期动态验证码证明。
create or replace function gpaway_internal.prepare_credential(p_action text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  sid uuid:=(auth.jwt()->>'session_id')::uuid;
  nonce uuid;
begin
  if p_action not in ('password','email') or uid is null or sid is null
    or not public.gpaway_session_allowed() or public.gpaway_is_suspended()
    or (p_action='password' and not exists(
      select 1 from jsonb_array_elements(auth.jwt()->'amr') as a
      where a->>'method' in ('otp','password','recovery')
        and (a->>'timestamp')::bigint between extract(epoch from now())-600 and extract(epoch from now())+5
    )) or (exists(select 1 from public.gpaway_user_totp where user_id=uid and enabled)
      and not exists(select 1 from public.gpaway_session_proofs
        where user_id=uid and session_id=sid and proof_kind='totp' and verified_at>now()-interval '10 minutes'))
  then raise exception 'Recent authentication required' using errcode='42501'; end if;
  insert into gpaway_internal.credential_permits(session_id,user_id,purpose)
    values(sid,uid,p_action) on conflict(session_id) do update
    set permit=gen_random_uuid(),purpose=excluded.purpose,expires_at=excluded.expires_at
    returning permit into nonce;
  return nonce;
end $$;
revoke all on function gpaway_internal.prepare_credential(text) from public,anon;
grant execute on function gpaway_internal.prepare_credential(text) to authenticated;

-- 对外只接受操作类型，身份来自经过验证的 JWT。
create or replace function public.gpaway_prepare_credential(p_action text)
returns uuid language sql security invoker set search_path='' as $$
  select gpaway_internal.prepare_credential(p_action);
$$;
revoke all on function public.gpaway_prepare_credential(text) from public,anon;
grant execute on function public.gpaway_prepare_credential(text) to authenticated;

-- 在 Auth 事务提交前查验数据库签发的随机许可。元数据只是传输字段，不能自行赋权。
create or replace function gpaway_internal.require_credential_permit()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  changed boolean:=new.encrypted_password is distinct from old.encrypted_password;
  changing_email boolean:=new.email_change is distinct from old.email_change and coalesce(new.email_change,'')<>'';
  sid uuid;
  nonce text;
begin
  if old.email_confirmed_at is null or (not changed and not changing_email) then return new; end if;
  if changed and changing_email then raise exception 'One action at a time'; end if;
  select raw_user_meta_data->>'gpaway_permit' into nonce from auth.users where id=new.id;
  delete from gpaway_internal.credential_permits p where p.user_id=new.id
    and p.permit::text=nonce and p.expires_at>clock_timestamp()
    and p.purpose=case when changed then 'password' else 'email' end
    and exists(select 1 from auth.sessions s where s.id=p.session_id and s.user_id=new.id
      and (s.not_after is null or s.not_after>clock_timestamp()))
    and not exists(select 1 from public.gpaway_account_suspensions where user_id=new.id and released_at is null)
    and (not exists(select 1 from public.gpaway_user_totp where user_id=new.id and enabled)
      or exists(select 1 from public.gpaway_session_proofs v where v.session_id=p.session_id
        and v.user_id=new.id and v.proof_kind='totp' and v.verified_at>now()-interval '10 minutes'))
    returning p.session_id into sid;
  if sid is null then raise exception 'Recent authentication required' using errcode='42501'; end if;
  if changed then
    delete from auth.sessions where user_id=new.id and id<>sid;
  end if;
  return new;
end $$;
revoke all on function gpaway_internal.require_credential_permit() from public,anon,authenticated;

-- 新增独立的导出验证码用途。已发放的其他用途验证码不可用于导出。
alter table public.gpaway_user_totp_codes drop constraint gpaway_user_totp_codes_purpose_check;
alter table public.gpaway_user_totp_codes add constraint gpaway_user_totp_codes_purpose_check
  check(purpose in ('bind','disable','login_fallback','passkey_bind','passkey_disable','passkey_delete','export'));

-- 同一账号同一用途串行签发。新码生效时立即作废旧码。
create or replace function gpaway_internal.limit_email_challenge()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text||':'||new.purpose,1));
  if exists(select 1 from public.gpaway_user_totp_codes where user_id=new.user_id and purpose=new.purpose and issued_at>now()-interval '60 seconds')
    or (select count(*) from public.gpaway_user_totp_codes where user_id=new.user_id and purpose=new.purpose and issued_at>now()-interval '1 hour')>=15
    then raise exception 'Wait before requesting another code'; end if;
  update public.gpaway_user_totp_codes set consumed=true where user_id=new.user_id and purpose=new.purpose and consumed=false;
  new.issued_at:=clock_timestamp();
  return new;
end $$;
revoke all on function gpaway_internal.limit_email_challenge() from public,anon,authenticated;
create trigger gpaway_email_challenge before insert on public.gpaway_user_totp_codes
for each row execute function gpaway_internal.limit_email_challenge();
notify pgrst,'reload schema';

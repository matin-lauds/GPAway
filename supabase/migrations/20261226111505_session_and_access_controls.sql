-- 只有学业同步和协议读取需要从浏览器直接访问数据表。
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname='public' and left(tablename,7)='gpaway_' loop
    execute format('alter table public.%I enable row level security',t.tablename);
    execute format('revoke all privileges on table public.%I from public, anon, authenticated',t.tablename);
  end loop;
end $$;
grant select, insert(user_id,state), update(state) on public.gpaway_account_state to authenticated;
grant select on public.gpaway_agreement_consents to authenticated;

-- 触发器由数据库调用，不需要向浏览器提供执行权限。
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace='public'::regnamespace and left(p.proname,7)='gpaway_'
      and (p.prorettype='trigger'::regtype or p.proname='gpaway_require_recent_otp')
  loop
    execute format('revoke execute on function %s from public,anon,authenticated',f.sig);
  end loop;
end $$;

create schema if not exists gpaway_internal;
revoke all on schema gpaway_internal from public, anon, authenticated;
grant usage on schema gpaway_internal to authenticated;

-- 区分可以继续二次验证的会话与已撤销会话。前端不得凭过期令牌申请验证。
create or replace function gpaway_internal.session_live()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.sessions s
    where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
      and (s.not_after is null or s.not_after>now())
      and not exists(select 1 from public.gpaway_account_suspensions b
        where b.user_id=s.user_id and b.suspended_at >= s.created_at));
$$;
revoke all on function gpaway_internal.session_live() from public,anon;
grant execute on function gpaway_internal.session_live() to authenticated;

-- 仅返回当前会话的有效性，不返回用户信息或验证器资料。
create or replace function public.gpaway_session_live()
returns boolean language sql stable security invoker set search_path='' as $$
  select gpaway_internal.session_live();
$$;
revoke all on function public.gpaway_session_live() from public,anon;
grant execute on function public.gpaway_session_live() to authenticated;

-- 所有登录方式和刷新后的 JWT 均绑定到相同的服务端会话及验证时间。
create or replace function public.gpaway_session_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select gpaway_internal.session_live() and
    (not exists(select 1 from public.gpaway_user_totp t where t.user_id=auth.uid() and t.enabled)
     or exists(select 1 from public.gpaway_session_proofs p where p.user_id=auth.uid()
       and p.session_id=(auth.jwt()->>'session_id')::uuid and p.verified_at>now()-interval '24 hours'));
$$;
revoke all on function public.gpaway_session_allowed() from public,anon;
grant execute on function public.gpaway_session_allowed() to authenticated;

-- 即使将来授予表权限，现有策略也不能越过暂停及会话校验。
do $$
declare t text;
begin
  foreach t in array array['gpaway_account_state','gpaway_ai_shortcuts','gpaway_agreement_consents','gpaway_appeals','gpaway_export_requests'] loop
    execute format('drop policy if exists session_gate on public.%I',t);
    execute format('create policy session_gate on public.%I as restrictive for all to authenticated
      using ((select auth.uid())=user_id and (select public.gpaway_session_allowed()) and not (select public.gpaway_is_suspended()))
      with check ((select auth.uid())=user_id and (select public.gpaway_session_allowed()) and not (select public.gpaway_is_suspended()))',t);
  end loop;
end $$;

-- 暂停、解封都撤销之前的登录会话。解封后只能用新会话登录。
create or replace function gpaway_internal.revoke_suspended_sessions()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or old.released_at is distinct from new.released_at then
    delete from auth.sessions where user_id=new.user_id;
  end if;
  return new;
end $$;
revoke all on function gpaway_internal.revoke_suspended_sessions() from public,anon,authenticated;
create trigger gpaway_revoke_on_suspension after insert or update of released_at
on public.gpaway_account_suspensions for each row execute function gpaway_internal.revoke_suspended_sessions();
notify pgrst,'reload schema';

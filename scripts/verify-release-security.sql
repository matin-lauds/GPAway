-- 在应用本次迁移的测试库以数据库管理员身份运行。任意断言失败即终止，成功时回滚全部模拟数据。
begin;
do $$
declare
 revision constant text:='v2.5-r1'; -- 与本次发布的 consent-release.json 一致。
 u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); ok boolean:=false;
 old_session uuid:=gen_random_uuid(); permit_id uuid;
 req uuid:=gen_random_uuid(); meter jsonb; remaining bigint;
begin
 -- 仅在事务内创建随机测试账号，不发邮件。
 insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values(u,'transaction-'||u||'@example.invalid',now(),'{}','{}');
 -- 单个合成账号检查删号验证码的并发写入条件和额度结算，所有记录随事务回滚。
 set local role service_role;
 insert into public.gpaway_deletion_codes(user_id,email,digest,issued_at,window_start)
   values(u,'transaction-'||u||'@example.invalid',repeat('0',64),now(),now()) on conflict do nothing;
 if not found then raise exception 'initial challenge rejected';end if;
 insert into public.gpaway_deletion_codes(user_id,email,digest,issued_at,window_start)
   values(u,'transaction-'||u||'@example.invalid',repeat('1',64),now(),now()) on conflict do nothing;
 if found then raise exception 'duplicate challenge accepted';end if;
 update public.gpaway_deletion_codes set issued_at=now()+interval '1 minute' where user_id=u and issued_at=now();
 if not found then raise exception 'challenge update rejected';end if;
 update public.gpaway_deletion_codes set sent_count=3 where user_id=u and issued_at=now();
 if found then raise exception 'stale challenge update accepted';end if;
 -- 不修改任何全局额度。先取消，再模拟十次各一个 token 的独立记账。
 meter:=public.gpaway_analysis_quota(u,'reserve',req,0,'flash');
 remaining:=(meter->>'availableTokens')::bigint;
 if meter->>'status' is distinct from 'ok' or coalesce(remaining,0)<11 then raise exception 'test quota unavailable';end if;
 if public.gpaway_analysis_quota(u,'reserve',gen_random_uuid(),0,'flash')->>'status' is distinct from 'busy' then raise exception 'parallel reservation';end if;
 perform public.gpaway_analysis_quota(u,'cancel',req,0,'flash');
 for i in 1..10 loop
   req:=gen_random_uuid();
   if public.gpaway_analysis_quota(u,'reserve',req,0,'flash')->>'status' is distinct from 'ok' then raise exception 'reserve';end if;
   meter:=public.gpaway_analysis_quota(u,'finish',req,1,'flash');
   if (meter->>'availableTokens')::bigint is distinct from remaining-i then raise exception 'usage mismatch';end if;
   if public.gpaway_analysis_quota(u,'finish',req,1,'flash')->>'status' is distinct from 'expired' then raise exception 'double charge';end if;
 end loop;
 if public.gpaway_analysis_quota(u,'reserve',gen_random_uuid(),0,'flash')->>'status' is distinct from 'limit' then raise exception 'burst limit';end if;
 reset role;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(s,u,now(),now()),(old_session,u,now()-interval '1 hour',now());
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s,'amr',jsonb_build_array(jsonb_build_object('method','otp','timestamp',extract(epoch from now())::bigint)))::text,true);
 -- 未开启动态验证时，邮箱验证足以申请变更许可并读写自己的数据。
 set local role authenticated;
 if not public.gpaway_session_allowed() or public.gpaway_is_suspended() then raise exception 'live gate';end if;
 if public.gpaway_claim_planned_refresh() is not true then raise exception 'first refresh';end if;
 if public.gpaway_claim_planned_refresh() is not false then raise exception 'duplicate refresh';end if;
 if has_table_privilege('authenticated','gpaway_internal.planned_refresh','select,insert,update,delete')
   or has_function_privilege('anon','public.gpaway_claim_planned_refresh()','execute') then
   raise exception 'refresh access';
 end if;
 reset role;
 update gpaway_internal.planned_refresh set checked_at=statement_timestamp()-interval '23 hours 59 minutes' where user_id=u;
 set local role authenticated;
 if public.gpaway_claim_planned_refresh() is not false then raise exception 'early refresh';end if;
 reset role;
 update gpaway_internal.planned_refresh set checked_at=statement_timestamp()-interval '24 hours' where user_id=u;
 set local role authenticated;
 if public.gpaway_claim_planned_refresh() is not true then raise exception 'expired refresh';end if;
 if public.gpaway_claim_planned_refresh() is not false then raise exception 'duplicate after renewal';end if;
 if public.gpaway_prepare_credential('password') is null then raise exception 'permit';end if;
 perform public.gpaway_record_agreement_consent(revision,revision);
 if not exists(select 1 from public.gpaway_agreement_consents where user_id=u and terms_version='v2.5' and cloud_transfer_accepted_at is not null) then raise exception 'consent';end if;
 insert into public.gpaway_account_state(user_id,state) values(u,'{"courses":[]}');
 reset role;
 -- 绑定后必须先完成本会话的验证。
 insert into public.gpaway_user_totp(user_id,enabled,totp_secrets) values(u,true,'[{"label":"test","secret":"synthetic"}]');
 update gpaway_internal.planned_refresh set checked_at=statement_timestamp()-interval '25 hours' where user_id=u;
 set local role authenticated;
 if public.gpaway_claim_planned_refresh() is not false then raise exception 'unverified refresh';end if;
 if public.gpaway_session_allowed() or exists(select 1 from public.gpaway_account_state where user_id=u) then raise exception 'factor denied';end if;
 begin perform public.gpaway_record_agreement_consent(revision,revision);exception when insufficient_privilege then ok:=true;end;
 if not ok then raise exception 'MFA needed';end if;
 begin
   perform public.gpaway_prepare_credential('password');
   raise exception 'missing TOTP proof accepted';
 exception when insufficient_privilege then null;end;
 reset role;
 -- 登录证明仍有效时，超过十分钟的动态验证也不能批准改密。
 insert into public.gpaway_session_proofs(session_id,user_id,verified_at,proof_kind) values(s,u,now()-interval '11 minutes','totp');
 set local role authenticated;
 if not public.gpaway_session_allowed() then raise exception 'stale proof fixture';end if;
 begin
   perform public.gpaway_prepare_credential('password');
   raise exception 'stale TOTP proof accepted';
 exception when insufficient_privilege then null;end;
 reset role;
 update public.gpaway_session_proofs set verified_at=now() where session_id=s and user_id=u;
 set local role authenticated;
 if not public.gpaway_session_allowed() or public.gpaway_is_suspended() then raise exception 'proof failed';end if;
 perform public.gpaway_record_agreement_consent(revision,revision);
 update public.gpaway_account_state set state='{"courses":[]}' where user_id=u;
 if not found then raise exception 'own state denied';end if;
 permit_id:=public.gpaway_prepare_credential('password');
 if permit_id is null then raise exception 'recent TOTP denied';end if;
 reset role;
 -- 在回滚前触发延迟校验，失效许可不得改密或撤销旧会话。
 update gpaway_internal.credential_permits set expires_at=clock_timestamp()-interval '1 second'
   where session_id=s and user_id=u and permit=permit_id;
 if not found then raise exception 'permit missing';end if;
 begin
   update auth.users set encrypted_password='expired-test-only',
     raw_user_meta_data=raw_user_meta_data||jsonb_build_object('gpaway_permit',permit_id) where id=u;
   set constraints all immediate;
   raise exception 'expired permit accepted';
 exception when insufficient_privilege then null;end;
 if not exists(select 1 from auth.sessions where user_id=u and id=old_session) then raise exception 'failed update revoked session';end if;
 -- 新许可只能消费一次。变更后只保留批准改密的这个会话。
 set local role authenticated;
 permit_id:=public.gpaway_prepare_credential('password');
 reset role;
 update auth.users set encrypted_password='valid-test-only',
   raw_user_meta_data=raw_user_meta_data||jsonb_build_object('gpaway_permit',permit_id) where id=u;
 set constraints all immediate;
 if exists(select 1 from gpaway_internal.credential_permits where user_id=u and session_id=s)
   or exists(select 1 from auth.sessions where user_id=u and id=old_session)
   or not public.gpaway_session_allowed() then raise exception 'password session revocation failed';end if;
 begin
   update auth.users set encrypted_password='replay-test-only',
     raw_user_meta_data=raw_user_meta_data||jsonb_build_object('gpaway_permit',permit_id) where id=u;
   raise exception 'replayed permit accepted';
 exception when insufficient_privilege then null;end;
 set constraints all deferred;
 -- 暂停应撤销旧登录，也禁止新登录以协议接口写入。
 insert into public.gpaway_account_suspensions(user_id,email,reason) values(u,'transaction-'||u||'@example.invalid','manual_admin');
 set local role authenticated;
 if public.gpaway_session_allowed() or not public.gpaway_is_suspended() then raise exception 'revoke';end if;
 ok:=false;
 begin perform public.gpaway_record_agreement_consent(revision,revision);exception when insufficient_privilege then ok:=true;end;
 if not ok then raise exception 'revoked could grant';end if;
 reset role;
 s:=gen_random_uuid();
 insert into auth.sessions(id,user_id,created_at,updated_at) values(s,u,clock_timestamp(),clock_timestamp());
 insert into public.gpaway_session_proofs(session_id,user_id,verified_at,proof_kind) values(s,u,now(),'totp');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s)::text,true);
 set local role authenticated;
 if not public.gpaway_session_allowed() or not public.gpaway_is_suspended() then raise exception 'suspended status failed';end if;
 ok:=false;
 begin perform public.gpaway_record_agreement_consent(revision,revision);exception when insufficient_privilege then ok:=true;end;
 if not ok or exists(select 1 from public.gpaway_account_state where user_id=u) then raise exception 'suspended read/write';end if;
 reset role;
end $$;
select true as consent_mfa_permit_revoke_suspension, true as deletion_code_reservation_and_quota;
rollback;

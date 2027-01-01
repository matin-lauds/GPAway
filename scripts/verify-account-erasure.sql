-- 只在单一回滚事务中验证模拟的注销、原授权清除和相同邮箱的重新注册。
begin;
do $$
declare
  old_uid uuid:=gen_random_uuid();
  new_uid uuid:=gen_random_uuid();
  test_mail text:='consent-check-'||old_uid||'@example.invalid';
  sid uuid:=gen_random_uuid();
  job text:='google-erasure:'||gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values(old_uid,test_mail,now(),'{"gpaway_synthetic":"withdraw-test"}','{}');
  insert into auth.sessions(id,user_id,created_at,updated_at) values(sid,old_uid,now(),now());
  insert into gpaway_internal.planned_refresh(user_id,checked_at) values(old_uid,now());
  insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
    select old_uid::text,old_uid,jsonb_build_object('sub',old_uid::text,'email',test_mail),p,now(),now()
    from unnest(array['google','azure']) p;
  insert into public.gpaway_agreement_consents(user_id,terms_version,privacy_version,cloud_transfer_accepted_at) values(old_uid,'v2.5','v2.5',now());
  insert into public.gpaway_ai_consents(user_id,consent_version,status,allow_vision_raw_image) values(old_uid,'ai-v1.1','granted',true);
  insert into public.gpaway_ai_consent_audit(user_id,action,consent_version) values(old_uid,'grant','ai-v1.1');
  delete from auth.users where id=old_uid and email=test_mail and raw_app_meta_data->>'gpaway_synthetic'='withdraw-test';
  if not found then raise exception 'test account missing';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',old_uid,'session_id',sid)::text,true);
  set local role authenticated;
  if public.gpaway_session_allowed() then raise exception 'session still allowed';end if;
  reset role;
  if exists(select from auth.sessions where user_id=old_uid) or exists(select from auth.identities where user_id=old_uid)
    or exists(select from gpaway_internal.planned_refresh where user_id=old_uid)
    or exists(select from public.gpaway_ai_consent_audit where user_id=old_uid)
    then raise exception 'old identity or authorization retained';end if;
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values(new_uid,test_mail,now(),'{"gpaway_synthetic":"withdraw-test"}','{}');
  insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
    select old_uid::text,new_uid,jsonb_build_object('sub',old_uid::text,'email',test_mail),p,now(),now()
    from unnest(array['google','azure']) p;
  if exists(select from public.gpaway_agreement_consents where user_id in (old_uid,new_uid))
    or exists(select from public.gpaway_ai_consents where user_id in (old_uid,new_uid))
    then raise exception 'consent carried over';end if;
  set local role service_role;
  if public.gpaway_reserve_attempt(job) is distinct from 1 then raise exception 'first claim'; end if;
  if public.gpaway_reserve_attempt(job) is distinct from 2 then raise exception 'duplicate claim'; end if;
  reset role;
end $$;
select true as consent_cleared, true as same_identities_no_inheritance, true as old_session_rejected, true as single_claim;
rollback;

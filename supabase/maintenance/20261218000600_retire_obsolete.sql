-- Optional maintenance only. Restore definitions from 20261205120100,
-- 20261210173000, 20261205120000 and 20261204210000. Keep legacy RPCs revoked.
drop function if exists public.gpaway_commit_major_change(jsonb,bigint) restrict;
drop function if exists public.gpaway_read_login_log(uuid,uuid,inet,text) restrict;
drop function if exists public.gpaway_delete_own_account() restrict;
drop function if exists public.gpaway_suspended_request(text,text,text,boolean,text,text) restrict;
do $$ declare rel text; populated boolean;
begin
 foreach rel in array array['gpaway_privacy_login_log','gpaway_support_requests','gpaway_suspended_request_codes'] loop
  if to_regclass('public.'||rel) is null then continue; end if;
  execute format('lock table public.%I in access exclusive mode',rel);
  execute format('select exists(select 1 from public.%I)',rel) into populated;
  if not populated then execute format('drop table public.%I restrict',rel); end if;
 end loop;
end $$;

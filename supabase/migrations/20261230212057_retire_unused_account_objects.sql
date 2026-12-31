-- These tables were superseded by verified admin sign-in, account appeals,
-- login logs and per-user quotas. Run after index_account_relations.
-- One transaction. Any data, new body reference or dependency aborts the change.
do $retire$
declare
  retired_tables constant text[] := array[
    'gpaway_admin_setup_codes', 'gpaway_analysis_unlimited', 'gpaway_privacy_login_log',
    'gpaway_support_requests', 'gpaway_suspended_request_codes'
  ];
  retired_functions constant text[] := array[
    'gpaway_archive_search', 'gpaway_commit_major_change', 'gpaway_delete_own_account',
    'gpaway_get_suspension_status', 'gpaway_read_login_log', 'gpaway_suspended_request'
  ];
  rel text;
  populated boolean;
begin
  perform set_config('lock_timeout','1500ms',true);
  foreach rel in array retired_tables loop
    if to_regclass('public.'||rel) is null then continue; end if;
    execute format('lock table public.%I in access exclusive mode',rel);
    execute format('select exists(select 1 from public.%I)',rel) into populated;
    if populated then
      raise exception 'Retirement stopped: % contains data',rel;
    end if;
  end loop;
  -- PL/pgSQL references inside function bodies may have no pg_depend entry.
  foreach rel in array (retired_tables || retired_functions) loop
    if exists (
      select 1 from pg_catalog.pg_proc p
      where p.pronamespace='public'::regnamespace
        and p.proname::text <> all(retired_functions)
        and p.prosrc ~ ('\m'||rel||'\M')
    ) then raise exception 'Retirement stopped: % is in use',rel; end if;
  end loop;

  drop function if exists public.gpaway_archive_search(uuid,text,integer) restrict;
  drop function if exists public.gpaway_commit_major_change(jsonb,bigint) restrict;
  drop function if exists public.gpaway_delete_own_account() restrict;
  drop function if exists public.gpaway_get_suspension_status() restrict;
  drop function if exists public.gpaway_read_login_log(uuid,uuid,inet,text) restrict;
  drop function if exists public.gpaway_suspended_request(text,text,text,boolean,text,text) restrict;
  foreach rel in array retired_tables loop
    if to_regclass('public.'||rel) is not null then
      execute format('drop table public.%I restrict',rel);
    end if;
  end loop;
end $retire$;

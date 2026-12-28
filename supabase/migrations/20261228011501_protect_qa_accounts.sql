-- Auth 管理端设置的账号标记必须同时绑定 UUID 与已确认邮箱。用户自填元数据不参与判断。
create or replace function gpaway_internal.is_qa_account(account_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = account_id and u.deleted_at is null and u.email_confirmed_at is not null
      and u.raw_app_meta_data->>'gpaway_qa_id' = u.id::text
      and u.raw_app_meta_data->>'gpaway_qa_email' = u.email
      and u.email ~ '^test-[a-z]+@gpaway[.]cn$'
  );
$$;
revoke all on function gpaway_internal.is_qa_account(uuid) from public, anon, authenticated, service_role;

-- 同时保护后台和自动风控写入。拒绝写入，防止发送虚假的封禁通知或撤销会话。
create or replace function gpaway_internal.reject_qa_suspension()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.released_at is null and gpaway_internal.is_qa_account(new.user_id) then
    raise exception 'Protected QA account' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function gpaway_internal.reject_qa_suspension() from public, anon, authenticated, service_role;
create trigger gpaway_protect_qa before insert or update of user_id, released_at
on public.gpaway_account_suspensions for each row execute function gpaway_internal.reject_qa_suspension();

-- 与 20261206120000 的操作保持一致，只豁免反复换专业导致的停用。
create or replace function public.gpaway_commit_verified_major_change(
  account_id uuid, address text, next_state jsonb, expected_revision bigint, proof text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  challenge public.gpaway_major_change_codes%rowtype;
  account_email text;
  account_ban timestamptz;
  previous_change timestamptz;
  prior_revision bigint;
  prior_state jsonb;
  saved_revision bigint;
  new_suspension_id uuid;
  new_suspended_at timestamptz;
  checked_at timestamptz := statement_timestamp();
begin
  select email, banned_until into account_email, account_ban
    from auth.users where id = account_id for update;
  if not found or account_email is distinct from address or account_email is null then
    raise exception 'Account unavailable' using errcode = '42501';
  end if;
  if account_ban > checked_at or exists (select 1 from public.gpaway_account_suspensions where user_id = account_id and released_at is null) then
    select id, suspended_at into new_suspension_id, new_suspended_at
      from public.gpaway_account_suspensions
      where user_id = account_id and released_at is null
      order by suspended_at desc limit 1;
    return jsonb_build_object('status', 'suspended', 'suspensionId', new_suspension_id, 'suspendedAt', new_suspended_at);
  end if;

  select revision, state into prior_revision, prior_state
    from public.gpaway_account_state where user_id = account_id for update;
  if next_state->>'majorChange' is not null and next_state->>'majorChange' = prior_state->>'majorChange'
     and next_state = prior_state then
    return jsonb_build_object('status', 'saved', 'revision', prior_revision);
  end if;
  if prior_revision is distinct from expected_revision then
    return jsonb_build_object('status', 'conflict');
  end if;
  if next_state->>'major' is null or next_state->>'majorChange' is null
     or next_state->>'major' = coalesce(prior_state->>'major', 'finance') then
    raise exception 'A different major is required' using errcode = '22023';
  end if;

  select * into challenge from public.gpaway_major_change_codes where user_id = account_id;
  if not found or challenge.email <> account_email or challenge.destination <> (next_state->>'major')
    or challenge.issued_at <= checked_at - interval '5 minutes' or challenge.attempts >= 5
    or challenge.consumed or proof is null then
    return jsonb_build_object('status', 'invalid_code');
  end if;
  if challenge.digest <> proof then
    update public.gpaway_major_change_codes set attempts = attempts + 1 where user_id = account_id;
    return jsonb_build_object('status', 'invalid_code');
  end if;
  update public.gpaway_major_change_codes set consumed = true where user_id = account_id;

  select previous_change_at into previous_change
    from public.gpaway_major_change_activity where user_id = account_id;
  if previous_change > checked_at - interval '30 days' and not gpaway_internal.is_qa_account(account_id) then
    insert into public.gpaway_account_suspensions(user_id, email, reason, suspended_at)
      values (account_id, account_email, 'repeat_major_change', checked_at)
      returning id, suspended_at into new_suspension_id, new_suspended_at;
    return jsonb_build_object(
      'status', 'suspended',
      'suspensionId', new_suspension_id,
      'suspendedAt', new_suspended_at,
      'email', account_email
    );
  end if;

  insert into public.gpaway_account_state (user_id, state) values (account_id, next_state)
    on conflict (user_id) do update set state = excluded.state
    returning revision into saved_revision;
  insert into public.gpaway_major_change_activity (user_id, last_change_at)
    values (account_id, checked_at)
    on conflict (user_id) do update
      set previous_change_at = gpaway_major_change_activity.last_change_at,
          last_change_at = excluded.last_change_at;
  return jsonb_build_object('status', 'saved', 'revision', saved_revision);
end;
$$;

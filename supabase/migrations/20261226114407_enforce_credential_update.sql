-- 校验变更申请，保留 Auth 原有的新、旧邮箱双验证码确认过程。
create constraint trigger gpaway_credential_check after update of encrypted_password,email_change on auth.users
deferrable initially deferred for each row execute function gpaway_internal.require_credential_permit();
notify pgrst,'reload schema';

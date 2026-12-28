-- 覆盖凭据、附件与申诉的外键，缩短关联记录清理时持锁时间。
set local lock_timeout = '2s';
create index if not exists credential_permits_user_idx on gpaway_internal.credential_permits(user_id);
create index if not exists gpaway_ai_attachment_message_idx on public.gpaway_ai_attachments(message_id);
create index if not exists gpaway_ai_attachment_session_idx on public.gpaway_ai_attachments(session_id);
create index if not exists gpaway_ai_plan_snapshot_session_idx on public.gpaway_ai_plan_snapshots(session_id);
create index if not exists gpaway_session_proof_user_idx on public.gpaway_session_proofs(user_id);
create index if not exists gpaway_support_request_suspension_idx on public.gpaway_support_requests(suspension_id);

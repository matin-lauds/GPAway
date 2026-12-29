-- Immutable, compressed pages. A verified collection is activated by publishing its KB document.
create table public.gpaway_kb_program_pages (
  bundle text not null check (bundle ~ '^[a-f0-9]{64}$'),
  part text not null check (part ~ '^(schools|wku|s-[0-9]{1,9}|p-[0-9]{1,9}-[0-9]{1,6})$'),
  payload bytea not null check (octet_length(payload) between 1 and 65536),
  digest text generated always as (encode(sha256(payload),'hex')) stored,
  primary key (bundle, part)
);
alter table public.gpaway_kb_program_pages enable row level security;
revoke all on public.gpaway_kb_program_pages from public, anon, authenticated, service_role;

-- Even the server-side reader only sees the current version of an approved, published document.
create function public.gpaway_graduate_pages(p_parts text[], p_bundle text default null)
returns table (bundle text, part text, payload text)
language sql stable security definer set search_path = '' as $$
  with active as (
    select d.metadata->>'bundle' as batch
    from public.gpaway_kb_documents d
    join public.gpaway_kb_versions v on v.document_id=d.id and v.version_no=d.current_version
      and v.metadata->>'bundle'=d.metadata->>'bundle'
    where d.deleted_at is null and d.review_status='published' and d.status='indexed'
      and d.doc_type='grad_program' and d.metadata->>'format'='graduate-v1'
    order by d.published_at desc nulls last, d.id
    limit 1
  )
  select p.bundle, p.part, encode(p.payload,'base64')
  from active a join public.gpaway_kb_program_pages p on p.bundle=a.batch
  where (p_bundle is null or p_bundle=a.batch)
    and cardinality(p_parts) between 1 and 16 and p.part=any(p_parts)
$$;
revoke all on function public.gpaway_graduate_pages(text[],text) from public, anon, authenticated;
grant execute on function public.gpaway_graduate_pages(text[],text) to service_role;

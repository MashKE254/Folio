-- ============================================================================
-- Folio Notes — Supabase Schema (CRDT Sync + Private Attachments + RLS)
-- ============================================================================

-- 1. Compacted Yjs document snapshots (one row per doc: 'index' or '<note-uuid>')
create table if not exists public.yjs_docs (
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_id text not null,
  snapshot text not null,          -- base64 encoded Yjs state update
  last_update_id bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id)
);

-- 2. Append-only Yjs incremental updates (streamed live via Realtime)
create table if not exists public.yjs_updates (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_id text not null,
  client_id text not null,
  payload text not null,           -- base64 encoded Yjs update
  created_at timestamptz not null default now()
);

create index if not exists yjs_updates_lookup_idx
  on public.yjs_updates (user_id, doc_id, id);

-- 3. Explicit Data API grants (authenticated users only; anon denied)
revoke all on public.yjs_docs from anon, public;
revoke all on public.yjs_updates from anon, public;
grant select, insert, update, delete on public.yjs_docs to authenticated;
grant select, insert, update, delete on public.yjs_updates to authenticated;
grant usage, select on sequence public.yjs_updates_id_seq to authenticated;

-- 4. Row-Level Security with (select auth.uid()) initPlan optimization
alter table public.yjs_docs enable row level security;
alter table public.yjs_updates enable row level security;

drop policy if exists "yjs_docs_select_own" on public.yjs_docs;
create policy "yjs_docs_select_own" on public.yjs_docs
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "yjs_docs_insert_own" on public.yjs_docs;
create policy "yjs_docs_insert_own" on public.yjs_docs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "yjs_docs_update_own" on public.yjs_docs;
create policy "yjs_docs_update_own" on public.yjs_docs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "yjs_docs_delete_own" on public.yjs_docs;
create policy "yjs_docs_delete_own" on public.yjs_docs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "yjs_updates_select_own" on public.yjs_updates;
create policy "yjs_updates_select_own" on public.yjs_updates
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "yjs_updates_insert_own" on public.yjs_updates;
create policy "yjs_updates_insert_own" on public.yjs_updates
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "yjs_updates_delete_own" on public.yjs_updates;
create policy "yjs_updates_delete_own" on public.yjs_updates
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 5. Enable Realtime live streaming for incremental Yjs updates
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'yjs_updates'
  ) then
    alter publication supabase_realtime add table public.yjs_updates;
  end if;
end $$;

-- 6. Private Storage bucket for images & file attachments (with upsert support)
insert into storage.buckets (id, name, public)
values ('attachments', 'attachments', false)
on conflict (id) do nothing;

drop policy if exists "attachments_select_own" on storage.objects;
create policy "attachments_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "attachments_insert_own" on storage.objects;
create policy "attachments_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "attachments_update_own" on storage.objects;
create policy "attachments_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "attachments_delete_own" on storage.objects;
create policy "attachments_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

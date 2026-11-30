-- ============================================================================
-- SmartMeet AI - Phase 3.2: Private Supabase Storage (meeting-media) & Metadata
-- ============================================================================
-- Run this migration in the Supabase SQL Editor after 001_initial_schema.sql.
-- Safe & non-destructive: preserves existing tables, rows, and policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add Storage Metadata Columns to public.meetings
-- ----------------------------------------------------------------------------
alter table public.meetings
  add column if not exists media_storage_bucket text not null default 'meeting-media';

alter table public.meetings
  add column if not exists media_storage_path text not null default '';

alter table public.meetings
  add column if not exists media_format text not null default '';

alter table public.meetings
  add column if not exists media_mime_type text not null default '';

alter table public.meetings
  add column if not exists media_size_bytes bigint not null default 0;

alter table public.meetings
  add column if not exists media_duration_seconds integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'meetings_media_size_bytes_non_negative'
      and conrelid = 'public.meetings'::regclass
  ) then
    alter table public.meetings
      add constraint meetings_media_size_bytes_non_negative
      check (media_size_bytes >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'meetings_media_duration_seconds_non_negative'
      and conrelid = 'public.meetings'::regclass
  ) then
    alter table public.meetings
      add constraint meetings_media_duration_seconds_non_negative
      check (media_duration_seconds is null or media_duration_seconds >= 0);
  end if;
end
$$;

create index if not exists idx_meetings_media_storage_path
  on public.meetings (media_storage_path)
  where media_storage_path <> '';

-- ----------------------------------------------------------------------------
-- 2. Create Private Storage Bucket: meeting-media (public = false)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'meeting-media',
  'meeting-media',
  false,
  262144000, -- 250 MiB (keep aligned with VITE_MAX_UPLOAD_MB)
  array[
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/wave',
    'audio/x-wav',
    'audio/vnd.wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/aac',
    'video/mp4',
    'application/mp4',
    'video/quicktime'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 3. Storage RLS Policies for meeting-media
--    Path convention: {user_id}/{meeting_id}/{filename}
--    Enforces authenticated ownership both by user_id folder prefix and
--    matching meeting ownership in public.meetings.
-- ----------------------------------------------------------------------------
drop policy if exists "Users can view own meeting media" on storage.objects;
create policy "Users can view own meeting media"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'meeting-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.meetings m
      where m.id::text = (storage.foldername(name))[2]
        and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can upload own meeting media" on storage.objects;
create policy "Users can upload own meeting media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'meeting-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.meetings m
      where m.id::text = (storage.foldername(name))[2]
        and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update own meeting media" on storage.objects;
create policy "Users can update own meeting media"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'meeting-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.meetings m
      where m.id::text = (storage.foldername(name))[2]
        and m.user_id = auth.uid()
    )
  )
  with check (
    bucket_id = 'meeting-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.meetings m
      where m.id::text = (storage.foldername(name))[2]
        and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete own meeting media" on storage.objects;
create policy "Users can delete own meeting media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'meeting-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.meetings m
      where m.id::text = (storage.foldername(name))[2]
        and m.user_id = auth.uid()
    )
  );

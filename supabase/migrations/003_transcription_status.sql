-- ============================================================================
-- SmartMeet AI - Phase 4: Whisper.cpp Transcription Status & Segment Timestamps
-- ============================================================================
-- Run this migration in the Supabase SQL Editor after 001_initial_schema.sql
-- and 002_storage_meeting_media.sql.
-- Safe & non-destructive: preserves existing tables, rows, and RLS policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add Transcription Status & Metadata Columns to public.meetings
-- ----------------------------------------------------------------------------
alter table public.meetings
  add column if not exists transcription_status text not null default 'pending';

alter table public.meetings
  add column if not exists transcription_error text not null default '';

alter table public.meetings
  add column if not exists transcription_model text not null default '';

alter table public.meetings
  add column if not exists transcription_language text not null default '';

alter table public.meetings
  add column if not exists transcript_text text not null default '';

alter table public.meetings
  add column if not exists transcribed_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'meetings_transcription_status_valid'
      and conrelid = 'public.meetings'::regclass
  ) then
    alter table public.meetings
      add constraint meetings_transcription_status_valid
      check (transcription_status in ('pending', 'processing', 'completed', 'failed'));
  end if;
end
$$;

create index if not exists idx_meetings_transcription_status
  on public.meetings (user_id, transcription_status);

-- ----------------------------------------------------------------------------
-- 2. Add Numeric Millisecond Timestamps to public.transcripts
-- ----------------------------------------------------------------------------
alter table public.transcripts
  add column if not exists start_ms integer not null default 0;

alter table public.transcripts
  add column if not exists end_ms integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'transcripts_start_ms_non_negative'
      and conrelid = 'public.transcripts'::regclass
  ) then
    alter table public.transcripts
      add constraint transcripts_start_ms_non_negative
      check (start_ms >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'transcripts_end_ms_non_negative'
      and conrelid = 'public.transcripts'::regclass
  ) then
    alter table public.transcripts
      add constraint transcripts_end_ms_non_negative
      check (end_ms >= 0);
  end if;
end
$$;

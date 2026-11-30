-- ============================================================================
-- SmartMeet AI - Phase 5: Gemini Summary Status & Action Item Source Tracking
-- ============================================================================
-- Run this migration in the Supabase SQL Editor after 001_initial_schema.sql,
-- 002_storage_meeting_media.sql, and 003_transcription_status.sql.
-- Safe & non-destructive: preserves existing tables, rows, and RLS policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add Summary Status & Metadata Columns to public.meetings
-- ----------------------------------------------------------------------------
alter table public.meetings
  add column if not exists summary_status text not null default 'pending';

alter table public.meetings
  add column if not exists summary_error text not null default '';

alter table public.meetings
  add column if not exists summary_model text not null default '';

alter table public.meetings
  add column if not exists summarized_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'meetings_summary_status_valid'
      and conrelid = 'public.meetings'::regclass
  ) then
    alter table public.meetings
      add constraint meetings_summary_status_valid
      check (summary_status in ('pending', 'processing', 'completed', 'failed'));
  end if;
end
$$;

create index if not exists idx_meetings_summary_status
  on public.meetings (user_id, summary_status);

-- ----------------------------------------------------------------------------
-- 2. Add Source Column to public.action_items (defaulting existing rows to 'manual')
-- ----------------------------------------------------------------------------
alter table public.action_items
  add column if not exists source text not null default 'manual';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'action_items_source_valid'
      and conrelid = 'public.action_items'::regclass
  ) then
    alter table public.action_items
      add constraint action_items_source_valid
      check (source in ('manual', 'ai'));
  end if;
end
$$;

create index if not exists idx_action_items_meeting_source
  on public.action_items (meeting_id, source);

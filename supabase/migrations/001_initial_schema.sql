-- ============================================================================
-- SmartMeet AI - Phase 2 Initial PostgreSQL Schema & Row Level Security
-- ============================================================================
-- Run this migration in the Supabase SQL Editor (or via Supabase CLI).
-- Tables: profiles, meetings, transcripts, summaries, action_items
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Helper Trigger Function for updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Profiles Table (1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Automatically provision a profile whenever a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when public.profiles.full_name = '' then excluded.full_name
          else public.profiles.full_name
        end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. Meetings Table
-- ----------------------------------------------------------------------------
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  category text not null default 'Product'
    check (category in ('Product', 'Design', 'Engineering', 'Customer')),
  status text not null default 'Draft'
    check (status in ('Summarized', 'Action Ready', 'Draft')),
  meeting_date timestamptz not null default now(),
  duration_minutes integer not null default 0 check (duration_minutes >= 0),
  audio_file_name text not null default '',
  participants jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure columns exist if an earlier minimal meetings/profiles table was created
alter table public.profiles add column if not exists email text not null default '';
alter table public.profiles add column if not exists full_name text not null default '';
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

alter table public.meetings add column if not exists category text not null default 'Product';
alter table public.meetings add column if not exists status text not null default 'Draft';
alter table public.meetings add column if not exists meeting_date timestamptz not null default now();
alter table public.meetings add column if not exists duration_minutes integer not null default 0;
alter table public.meetings add column if not exists audio_file_name text not null default '';
alter table public.meetings add column if not exists participants jsonb not null default '[]'::jsonb;
alter table public.meetings add column if not exists notes text not null default '';
alter table public.meetings add column if not exists created_at timestamptz not null default now();
alter table public.meetings add column if not exists updated_at timestamptz not null default now();

-- Backfill profiles for any auth.users created before the trigger was installed
insert into public.profiles (id, email, full_name)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(u.raw_user_meta_data ->> 'full_name', '')
from auth.users u
on conflict (id) do nothing;

create index if not exists idx_meetings_user_created
  on public.meetings (user_id, created_at desc);

create index if not exists idx_meetings_user_status
  on public.meetings (user_id, status);

drop trigger if exists trg_meetings_updated_at on public.meetings;
create trigger trg_meetings_updated_at
  before update on public.meetings
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Transcripts Table (child of meetings)
-- ----------------------------------------------------------------------------
create table if not exists public.transcripts (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  speaker_name text not null,
  speaker_role text not null default 'Participant',
  timestamp_label text not null default '00:00',
  segment_order integer not null default 0 check (segment_order >= 0),
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transcripts_meeting_order
  on public.transcripts (meeting_id, segment_order asc);

drop trigger if exists trg_transcripts_updated_at on public.transcripts;
create trigger trg_transcripts_updated_at
  before update on public.transcripts
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Summaries Table (1:1 child of meetings)
-- ----------------------------------------------------------------------------
create table if not exists public.summaries (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meetings(id) on delete cascade,
  preview_text text not null default '',
  executive_summary jsonb not null default '[]'::jsonb,
  key_decisions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_summaries_meeting_id
  on public.summaries (meeting_id);

drop trigger if exists trg_summaries_updated_at on public.summaries;
create trigger trg_summaries_updated_at
  before update on public.summaries
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Action Items Table (child of meetings)
-- ----------------------------------------------------------------------------
create table if not exists public.action_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  task text not null check (char_length(trim(task)) > 0),
  owner_name text not null default 'Unassigned',
  due_date_label text not null default 'TBD',
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_action_items_meeting_id
  on public.action_items (meeting_id, created_at asc);

create index if not exists idx_action_items_meeting_completed
  on public.action_items (meeting_id, completed);

drop trigger if exists trg_action_items_updated_at on public.action_items;
create trigger trg_action_items_updated_at
  before update on public.action_items
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 7. Grants & Row Level Security (RLS) Policies
-- ============================================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.meetings to authenticated;
grant select, insert, update, delete on public.transcripts to authenticated;
grant select, insert, update, delete on public.summaries to authenticated;
grant select, insert, update, delete on public.action_items to authenticated;

alter table public.profiles enable row level security;
alter table public.meetings enable row level security;
alter table public.transcripts enable row level security;
alter table public.summaries enable row level security;
alter table public.action_items enable row level security;

-- Profiles: users can view and update only their own profile
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Meetings: users can CRUD only meetings they own
drop policy if exists "Users can view own meetings" on public.meetings;
create policy "Users can view own meetings"
  on public.meetings for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own meetings" on public.meetings;
create policy "Users can insert own meetings"
  on public.meetings for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own meetings" on public.meetings;
create policy "Users can update own meetings"
  on public.meetings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own meetings" on public.meetings;
create policy "Users can delete own meetings"
  on public.meetings for delete
  using (auth.uid() = user_id);

-- Transcripts: accessible only through meetings owned by auth.uid()
drop policy if exists "Users can view transcripts of own meetings" on public.transcripts;
create policy "Users can view transcripts of own meetings"
  on public.transcripts for select
  using (
    exists (
      select 1 from public.meetings m
      where m.id = transcripts.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can insert transcripts for own meetings" on public.transcripts;
create policy "Users can insert transcripts for own meetings"
  on public.transcripts for insert
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = transcripts.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update transcripts of own meetings" on public.transcripts;
create policy "Users can update transcripts of own meetings"
  on public.transcripts for update
  using (
    exists (
      select 1 from public.meetings m
      where m.id = transcripts.meeting_id and m.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = transcripts.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete transcripts of own meetings" on public.transcripts;
create policy "Users can delete transcripts of own meetings"
  on public.transcripts for delete
  using (
    exists (
      select 1 from public.meetings m
      where m.id = transcripts.meeting_id and m.user_id = auth.uid()
    )
  );

-- Summaries: accessible only through meetings owned by auth.uid()
drop policy if exists "Users can view summaries of own meetings" on public.summaries;
create policy "Users can view summaries of own meetings"
  on public.summaries for select
  using (
    exists (
      select 1 from public.meetings m
      where m.id = summaries.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can insert summaries for own meetings" on public.summaries;
create policy "Users can insert summaries for own meetings"
  on public.summaries for insert
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = summaries.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update summaries of own meetings" on public.summaries;
create policy "Users can update summaries of own meetings"
  on public.summaries for update
  using (
    exists (
      select 1 from public.meetings m
      where m.id = summaries.meeting_id and m.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = summaries.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete summaries of own meetings" on public.summaries;
create policy "Users can delete summaries of own meetings"
  on public.summaries for delete
  using (
    exists (
      select 1 from public.meetings m
      where m.id = summaries.meeting_id and m.user_id = auth.uid()
    )
  );

-- Action Items: accessible only through meetings owned by auth.uid()
drop policy if exists "Users can view action items of own meetings" on public.action_items;
create policy "Users can view action items of own meetings"
  on public.action_items for select
  using (
    exists (
      select 1 from public.meetings m
      where m.id = action_items.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can insert action items for own meetings" on public.action_items;
create policy "Users can insert action items for own meetings"
  on public.action_items for insert
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = action_items.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update action items of own meetings" on public.action_items;
create policy "Users can update action items of own meetings"
  on public.action_items for update
  using (
    exists (
      select 1 from public.meetings m
      where m.id = action_items.meeting_id and m.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = action_items.meeting_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete action items of own meetings" on public.action_items;
create policy "Users can delete action items of own meetings"
  on public.action_items for delete
  using (
    exists (
      select 1 from public.meetings m
      where m.id = action_items.meeting_id and m.user_id = auth.uid()
    )
  );

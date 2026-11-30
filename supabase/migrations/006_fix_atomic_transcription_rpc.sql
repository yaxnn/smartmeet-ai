-- ============================================================================
-- SmartMeet AI - Phase 8 Stage 4 Fix: Fix PostgreSQL Special Forms in RPC
-- ============================================================================
-- Run this migration in the Supabase SQL Editor AFTER 005_atomic_transcription_rpc.sql.
--
-- Root Cause Fixed:
--   Migration 005 qualified COALESCE, NULLIF, and GREATEST with `pg_catalog.`.
--   In PostgreSQL, COALESCE/NULLIF/GREATEST are SQL syntactic expressions
--   (CoalesceExpr / NullIfExpr / MinMaxExpr), not callable functions in pg_catalog,
--   causing runtime error:
--     `function pg_catalog.coalesce(text, unknown) does not exist`
--
-- Fix:
--   Replace `pg_catalog.coalesce`, `pg_catalog.nullif`, and `pg_catalog.greatest`
--   with standard SQL `coalesce`, `nullif`, and `greatest` while keeping
--   SECURITY INVOKER, `SET search_path = ''`, row locking, RLS enforcement,
--   and exact existing parameter signature and grants.
-- ============================================================================

create or replace function public.replace_meeting_transcription(
  p_meeting_id uuid,
  p_model text,
  p_language text,
  p_transcript_text text,
  p_duration_seconds numeric default 0,
  p_segments jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_locked_meeting_id uuid;
  v_language text;
  v_transcript_text text;
  v_duration_seconds numeric;
  v_duration_int integer;
  v_duration_minutes integer;
  v_segments jsonb;
  v_elem jsonb;
  v_elem_order integer;
  v_start_ms integer;
  v_end_ms integer;
  v_transcribed_at timestamptz;
  v_inserted_count integer := 0;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required to save meeting transcription.'
      using errcode = '42501';
  end if;

  if p_meeting_id is null then
    raise exception 'Meeting ID is required.'
      using errcode = '22023';
  end if;

  if pg_catalog.btrim(coalesce(p_model, '')) = '' then
    raise exception 'Transcription model is required.'
      using errcode = '22023';
  end if;

  v_language := coalesce(nullif(pg_catalog.btrim(p_language), ''), 'auto');
  v_transcript_text := coalesce(pg_catalog.btrim(p_transcript_text), '');

  if p_duration_seconds is null then
    v_duration_seconds := 0;
  elsif p_duration_seconds < 0 then
    raise exception 'Duration seconds must be non-negative.'
      using errcode = '22023';
  else
    v_duration_seconds := p_duration_seconds;
  end if;

  if p_segments is null then
    v_segments := '[]'::jsonb;
  elsif pg_catalog.jsonb_typeof(p_segments) <> 'array' then
    raise exception 'Segments payload must be a JSON array.'
      using errcode = '22023';
  else
    v_segments := p_segments;
  end if;

  -- Acquire an exclusive row lock on the owned meeting before mutating child rows
  -- so concurrent replacement calls serialize cleanly. SECURITY INVOKER ensures
  -- PostgreSQL RLS policies on public.meetings and public.transcripts apply.
  select m.id
    into v_locked_meeting_id
  from public.meetings as m
  where m.id = p_meeting_id
    and m.user_id = v_user_id
  for update;

  if v_locked_meeting_id is null then
    raise exception 'Meeting not found or access denied.'
      using errcode = '42501';
  end if;

  -- Validate every segment payload upfront before mutating any rows
  for v_elem in
    select value
    from pg_catalog.jsonb_array_elements(v_segments)
  loop
    if pg_catalog.jsonb_typeof(v_elem) <> 'object' then
      raise exception 'Each transcript segment must be a JSON object.'
        using errcode = '22023';
    end if;

    if pg_catalog.btrim(coalesce(v_elem->>'content', '')) = '' then
      raise exception 'Each transcript segment must contain non-empty content.'
        using errcode = '22023';
    end if;

    if (v_elem ? 'segment_order') and pg_catalog.jsonb_typeof(v_elem->'segment_order') <> 'null' then
      if pg_catalog.jsonb_typeof(v_elem->'segment_order') <> 'number' then
        raise exception 'Segment order must be an integer.'
          using errcode = '22023';
      end if;
      v_elem_order := (v_elem->>'segment_order')::integer;
      if v_elem_order < 0 then
        raise exception 'Segment order must be non-negative.'
          using errcode = '22023';
      end if;
    end if;

    if (v_elem ? 'start_ms') and pg_catalog.jsonb_typeof(v_elem->'start_ms') <> 'null' then
      if pg_catalog.jsonb_typeof(v_elem->'start_ms') <> 'number' then
        raise exception 'Segment start_ms must be numeric.'
          using errcode = '22023';
      end if;
      v_start_ms := pg_catalog.round((v_elem->>'start_ms')::numeric)::integer;
    else
      v_start_ms := 0;
    end if;

    if v_start_ms < 0 then
      raise exception 'Segment start_ms must be non-negative.'
        using errcode = '22023';
    end if;

    if (v_elem ? 'end_ms') and pg_catalog.jsonb_typeof(v_elem->'end_ms') <> 'null' then
      if pg_catalog.jsonb_typeof(v_elem->'end_ms') <> 'number' then
        raise exception 'Segment end_ms must be numeric.'
          using errcode = '22023';
      end if;
      v_end_ms := pg_catalog.round((v_elem->>'end_ms')::numeric)::integer;
    else
      v_end_ms := v_start_ms;
    end if;

    if v_end_ms < 0 or v_end_ms < v_start_ms then
      raise exception 'Segment end_ms must be non-negative and >= start_ms.'
        using errcode = '22023';
    end if;
  end loop;

  delete from public.transcripts as t
  where t.meeting_id = p_meeting_id;

  if pg_catalog.jsonb_array_length(v_segments) > 0 then
    insert into public.transcripts (
      meeting_id,
      speaker_name,
      speaker_role,
      timestamp_label,
      segment_order,
      start_ms,
      end_ms,
      content
    )
    select
      p_meeting_id,
      coalesce(nullif(pg_catalog.btrim(s.speaker_name), ''), 'Speaker'),
      coalesce(nullif(pg_catalog.btrim(s.speaker_role), ''), 'Whisper Transcript'),
      coalesce(nullif(pg_catalog.btrim(s.timestamp_label), ''), '00:00'),
      coalesce(s.segment_order, (elem.ord - 1)::integer),
      pg_catalog.round(coalesce(s.start_ms, 0))::integer,
      greatest(
        pg_catalog.round(coalesce(s.start_ms, 0))::integer,
        pg_catalog.round(coalesce(s.end_ms, s.start_ms, 0))::integer
      ),
      pg_catalog.btrim(s.content)
    from pg_catalog.jsonb_array_elements(v_segments) with ordinality as elem(val, ord)
    cross join lateral pg_catalog.jsonb_to_record(elem.val) as s(
      speaker_name text,
      speaker_role text,
      timestamp_label text,
      segment_order integer,
      start_ms numeric,
      end_ms numeric,
      content text
    )
    order by coalesce(s.segment_order, (elem.ord - 1)::integer) asc, elem.ord asc;

    get diagnostics v_inserted_count = row_count;
  end if;

  v_transcribed_at := pg_catalog.clock_timestamp();
  v_duration_int := case
    when v_duration_seconds > 0 then pg_catalog.round(v_duration_seconds)::integer
    else null
  end;
  v_duration_minutes := case
    when v_duration_seconds > 0 then greatest(1, pg_catalog.round(v_duration_seconds / 60.0)::integer)
    else null
  end;

  update public.meetings as m
  set
    transcription_status = 'completed',
    transcription_error = '',
    transcription_model = pg_catalog.btrim(p_model),
    transcription_language = v_language,
    transcript_text = v_transcript_text,
    transcribed_at = v_transcribed_at,
    media_duration_seconds = coalesce(v_duration_int, m.media_duration_seconds),
    duration_minutes = coalesce(v_duration_minutes, m.duration_minutes)
  where m.id = p_meeting_id
    and m.user_id = v_user_id;

  if not found then
    raise exception 'Failed to update meeting transcription metadata.'
      using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'meeting_id', p_meeting_id,
    'transcribed_at', v_transcribed_at,
    'segment_count', v_inserted_count
  );
end;
$$;

revoke all on function public.replace_meeting_transcription(
  uuid,
  text,
  text,
  text,
  numeric,
  jsonb
) from public, anon;

grant execute on function public.replace_meeting_transcription(
  uuid,
  text,
  text,
  text,
  numeric,
  jsonb
) to authenticated;

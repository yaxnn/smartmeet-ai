-- ============================================================================
-- PostgreSQL Verification Script for 005_atomic_transcription_rpc.sql
-- ============================================================================
-- Execute against a PostgreSQL / Supabase database with migrations 001..005
-- applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/005_atomic_transcription_rpc_test.sql
--
-- Wrapped in BEGIN ... ROLLBACK so test fixtures leave no persistent data.
-- ============================================================================

begin;

do $$
declare
  v_owner_id uuid := '11111111-1111-4111-8111-111111111111';
  v_other_id uuid := '99999999-9999-4999-8999-999999999999';
  v_meeting_id uuid := '22222222-2222-4222-8222-222222222222';
  v_res jsonb;
  v_count integer;
  v_status text;
  v_text text;
begin
  -- Verify execute privileges (revoked from PUBLIC/anon, granted to authenticated)
  if has_function_privilege('anon', 'public.replace_meeting_transcription(uuid,text,text,text,numeric,jsonb)', 'execute') then
    raise exception 'Security check failed: anon must not execute replace_meeting_transcription';
  end if;

  if not has_function_privilege('authenticated', 'public.replace_meeting_transcription(uuid,text,text,text,numeric,jsonb)', 'execute') then
    raise exception 'Security check failed: authenticated must execute replace_meeting_transcription';
  end if;

  insert into auth.users (id, email)
  values (v_owner_id, 'owner-test@smartmeet.local'), (v_other_id, 'other-test@smartmeet.local')
  on conflict (id) do nothing;

  insert into public.meetings (
    id, user_id, title, category, status, transcription_status, transcription_model, transcript_text
  ) values (
    v_meeting_id, v_owner_id, 'Atomic RPC Test Meeting', 'Engineering', 'Draft', 'completed', 'tiny', 'prior transcript'
  );

  insert into public.transcripts (
    meeting_id, speaker_name, speaker_role, timestamp_label, segment_order, start_ms, end_ms, content
  ) values (
    v_meeting_id, 'Speaker', 'Whisper Transcript', '00:00', 0, 0, 1000, 'prior segment'
  );

  -- Switch to authenticated caller role with owner JWT claim
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  -- 1. Successful atomic replacement
  v_res := public.replace_meeting_transcription(
    v_meeting_id,
    'base',
    'en',
    'first second',
    65,
    '[{"speaker_name":"Speaker","speaker_role":"Whisper Transcript","timestamp_label":"00:00","segment_order":0,"start_ms":0,"end_ms":500,"content":"first"},{"speaker_name":"Speaker","speaker_role":"Whisper Transcript","timestamp_label":"00:01","segment_order":1,"start_ms":500,"end_ms":1000,"content":"second"}]'::jsonb
  );
  if (v_res->>'segment_count')::integer <> 2 then
    raise exception 'Expected segment_count=2, got %', v_res;
  end if;

  -- 2. Invalid segment payload inside subtransaction rolls back cleanly without wiping replacement
  begin
    perform public.replace_meeting_transcription(
      v_meeting_id,
      'small',
      'en',
      'should rollback',
      10,
      '[{"content":"bad","start_ms":500,"end_ms":100}]'::jsonb
    );
    raise exception 'Expected invalid timestamps error was not raised';
  exception when invalid_parameter_value then
    null;
  end;

  select count(*) into v_count from public.transcripts where meeting_id = v_meeting_id;
  select transcription_status, transcript_text into v_status, v_text from public.meetings where id = v_meeting_id;
  if v_count <> 2 or v_status <> 'completed' or v_text <> 'first second' then
    raise exception 'Rollback integrity failed: count=% status=% text=%', v_count, v_status, v_text;
  end if;

  -- 3. Empty transcript clears rows cleanly
  v_res := public.replace_meeting_transcription(v_meeting_id, 'tiny', 'en', '', 12, '[]'::jsonb);
  select count(*) into v_count from public.transcripts where meeting_id = v_meeting_id;
  if v_count <> 0 then
    raise exception 'Expected 0 segments for empty transcript, got %', v_count;
  end if;

  -- 4. Unauthorized caller blocked
  perform set_config('request.jwt.claims', json_build_object('sub', v_other_id::text, 'role', 'authenticated')::text, true);
  begin
    perform public.replace_meeting_transcription(v_meeting_id, 'tiny', 'en', 'hijack', 5, '[]'::jsonb);
    raise exception 'Unauthorized caller was not blocked';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

rollback;

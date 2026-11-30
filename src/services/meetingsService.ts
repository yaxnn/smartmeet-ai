import type { SupportedMediaFormat } from '@/lib/mediaUpload';
import { getSupabaseClient } from '@/lib/supabase';
import {
  deleteMeetingMedia,
  uploadMeetingMedia,
  type UploadProgressEvent,
} from '@/services/storageService';
import type {
  ActionItemRow,
  Database,
  MeetingRow,
  SummaryRow,
  TranscriptRow,
} from '@/types/database';
import type {
  ActionItem,
  Meeting,
  MeetingCategory,
  MeetingStatus,
  Participant,
  TranscriptLine,
} from '@/types/meeting';

export interface CreateMeetingInput {
  title: string;
  category: MeetingCategory;
  participants: Participant[];
  audioFileName: string;
  notes: string;
  durationMinutes?: number;
}

export type UploadLifecycleStage =
  | 'creating_record'
  | 'uploading_media'
  | 'saving_metadata';

export interface CreateMeetingWithMediaInput extends CreateMeetingInput {
  media?: {
    file: File;
    format: SupportedMediaFormat;
    mimeType: string;
    sizeBytes: number;
    durationSeconds: number | null;
    sanitizedFileName: string;
  };
  signal?: AbortSignal;
  onUploadProgress?: (progress: UploadProgressEvent) => void;
  onStageChange?: (stage: UploadLifecycleStage) => void;
}

export interface UpdateMeetingInput {
  title?: string;
  category?: MeetingCategory;
  status?: MeetingStatus;
  notes?: string;
  durationMinutes?: number;
}

export interface CreateActionItemInput {
  meetingId: string;
  task: string;
  owner: string;
  dueDate: string;
}

interface JoinedMeetingRow extends MeetingRow {
  summaries?: SummaryRow | SummaryRow[] | null;
  transcripts?: TranscriptRow[] | null;
  action_items?: ActionItemRow[] | null;
}

const MEETING_LIST_COLUMNS = [
  'id',
  'user_id',
  'title',
  'category',
  'status',
  'meeting_date',
  'duration_minutes',
  'audio_file_name',
  'media_storage_bucket',
  'media_storage_path',
  'media_format',
  'media_mime_type',
  'media_size_bytes',
  'media_duration_seconds',
  'transcription_status',
  'transcription_error',
  'transcription_model',
  'transcription_language',
  'transcribed_at',
  'summary_status',
  'summary_error',
  'summary_model',
  'summarized_at',
  'participants',
  'notes',
  'created_at',
  'updated_at',
].join(', ');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST200' ||
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    /schema cache/i.test(error.message ?? '') ||
    /does not exist/i.test(error.message ?? '')
  );
}

function formatMeetingDate(isoString: string): { dateLabel: string; timeRange: string } {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return { dateLabel: 'Recent', timeRange: 'Saved in Supabase' };
  }

  const now = new Date();
  const isToday =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();

  const dateLabel = isToday
    ? 'Today'
    : isYesterday
      ? 'Yesterday'
      : parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const timeRange = parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  return { dateLabel, timeRange };
}

function normalizeSummary(raw: SummaryRow | SummaryRow[] | null | undefined): SummaryRow | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function mapMeetingRow(row: JoinedMeetingRow): Meeting {
  const summary = normalizeSummary(row.summaries);
  const transcripts = [...(row.transcripts ?? [])].sort(
    (a, b) => a.segment_order - b.segment_order
  );
  const actionItems = [...(row.action_items ?? [])].sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  );
  const { dateLabel, timeRange } = formatMeetingDate(row.meeting_date || row.created_at);

  const mappedTranscripts: TranscriptLine[] = transcripts.map((t) => ({
    id: t.id,
    speaker: t.speaker_name,
    role: t.speaker_role,
    timestamp: t.timestamp_label,
    startMs: t.start_ms ?? undefined,
    endMs: t.end_ms ?? undefined,
    text: t.content,
  }));

  const mappedActions: ActionItem[] = actionItems.map((a) => ({
    id: a.id,
    task: a.task,
    owner: a.owner_name,
    dueDate: a.due_date_label,
    completed: a.completed,
    source: a.source === 'ai' ? 'ai' : 'manual',
  }));

  const durationMins = row.duration_minutes ?? 0;

  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    category: row.category ?? 'Product',
    dateLabel,
    timeRange,
    duration: durationMins > 0 ? `${durationMins} min` : 'Pending audio',
    durationMinutes: durationMins,
    status: row.status ?? 'Draft',
    transcriptionStatus: row.transcription_status ?? 'pending',
    transcriptionError: row.transcription_error || undefined,
    transcriptionModel: row.transcription_model || undefined,
    transcriptionLanguage: row.transcription_language || undefined,
    transcriptText: row.transcript_text || undefined,
    transcribedAt: row.transcribed_at ?? null,
    summaryStatus: row.summary_status ?? 'pending',
    summaryError: row.summary_error || undefined,
    summaryModel: row.summary_model || undefined,
    summarizedAt: row.summarized_at ?? null,
    audioFileName: row.audio_file_name || 'No media attached',
    mediaStorageBucket: row.media_storage_bucket || undefined,
    mediaStoragePath: row.media_storage_path || undefined,
    mediaFormat: row.media_format || undefined,
    mediaMimeType: row.media_mime_type || undefined,
    mediaSizeBytes: row.media_size_bytes ?? undefined,
    mediaDurationSeconds: row.media_duration_seconds ?? null,
    notes: row.notes ?? '',
    createdAt: row.created_at,
    participants: Array.isArray(row.participants) ? row.participants : [],
    summaryPreview:
      summary?.preview_text ||
      row.notes ||
      'No AI summary generated yet. Transcribe the meeting audio to generate a brief.',
    executiveSummary:
      summary?.executive_summary && summary.executive_summary.length > 0
        ? summary.executive_summary
        : [
            row.notes?.trim() ||
              'This meeting workspace is persisted in PostgreSQL with Row Level Security.',
            'Run Whisper.cpp transcription and Gemini summary generation when ready.',
          ],
    keyDecisions:
      summary?.key_decisions && summary.key_decisions.length > 0
        ? summary.key_decisions
        : ['Meeting metadata stored securely under your user account.'],
    actionItems: mappedActions,
    transcript: mappedTranscripts,
  };
}

export async function fetchMeetingsForUser(userId: string): Promise<Meeting[]> {
  const client = getSupabaseClient();
  // Dashboard list omits full transcript segments and transcript_text;
  // full transcripts hydrate on demand via fetchMeetingById when opening a workspace.
  const { data, error } = await client
    .from('meetings')
    .select(
      `
      ${MEETING_LIST_COLUMNS},
      summaries (*),
      action_items (*)
    `
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (!error) {
    return ((data ?? []) as unknown as JoinedMeetingRow[]).map(mapMeetingRow);
  }

  if (isMissingRelationError(error)) {
    const baseRes = await client
      .from('meetings')
      .select(MEETING_LIST_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (baseRes.error) {
      throw new Error(baseRes.error.message);
    }

    return ((baseRes.data ?? []) as unknown as JoinedMeetingRow[]).map(mapMeetingRow);
  }

  throw new Error(error.message);
}

export async function fetchMeetingById(meetingId: string): Promise<Meeting | null> {
  if (!isValidUuid(meetingId)) {
    return null;
  }

  const client = getSupabaseClient();
  const { data, error } = await client
    .from('meetings')
    .select(
      `
      *,
      summaries (*),
      transcripts (*),
      action_items (*)
    `
    )
    .eq('id', meetingId)
    .maybeSingle();

  if (!error) {
    if (!data) return null;
    return mapMeetingRow(data as unknown as JoinedMeetingRow);
  }

  if (isMissingRelationError(error)) {
    const baseRes = await client
      .from('meetings')
      .select('*')
      .eq('id', meetingId)
      .maybeSingle();

    if (baseRes.error) {
      throw new Error(baseRes.error.message);
    }

    if (!baseRes.data) return null;
    return mapMeetingRow(baseRes.data as unknown as JoinedMeetingRow);
  }

  throw new Error(error.message);
}

async function deleteMeetingRowOnly(meetingId: string): Promise<void> {
  const client = getSupabaseClient();
  await client.from('meetings').delete().eq('id', meetingId);
}

export async function createMeeting(
  userId: string,
  input: CreateMeetingWithMediaInput
): Promise<Meeting> {
  const client = getSupabaseClient();
  const cleanTitle = input.title.trim() || 'Untitled Strategy Sync';
  const cleanNotes = input.notes.trim();
  const fileName = input.media?.file.name ?? (input.audioFileName.trim() || 'No media attached');

  input.onStageChange?.('creating_record');

  const { data: createdMeeting, error: meetingError } = await client
    .from('meetings')
    .insert({
      user_id: userId,
      title: cleanTitle,
      category: input.category,
      status: 'Draft',
      duration_minutes: input.durationMinutes ?? 0,
      audio_file_name: fileName,
      participants: input.participants,
      notes: cleanNotes,
    })
    .select('*')
    .single();

  if (meetingError || !createdMeeting) {
    throw new Error(meetingError?.message || 'Unable to create meeting.');
  }

  let uploadedStoragePath: string | null = null;

  try {
    if (input.media) {
      input.onStageChange?.('uploading_media');

      const uploaded = await uploadMeetingMedia({
        userId,
        meetingId: createdMeeting.id,
        file: input.media.file,
        mimeType: input.media.mimeType,
        sanitizedFileName: input.media.sanitizedFileName,
        signal: input.signal,
        onProgress: input.onUploadProgress,
      });

      uploadedStoragePath = uploaded.storagePath;

      input.onStageChange?.('saving_metadata');

      const { error: mediaMetaError } = await client
        .from('meetings')
        .update({
          audio_file_name: input.media.file.name,
          media_storage_bucket: uploaded.bucket,
          media_storage_path: uploaded.storagePath,
          media_format: input.media.format,
          media_mime_type: input.media.mimeType,
          media_size_bytes: input.media.sizeBytes,
          media_duration_seconds:
            input.media.durationSeconds !== null
              ? Math.round(input.media.durationSeconds)
              : null,
        })
        .eq('id', createdMeeting.id);

      if (mediaMetaError) {
        throw new Error(
          `Media uploaded, but saving file metadata to meetings failed: ${mediaMetaError.message}`
        );
      }
    }

    const previewText =
      cleanNotes ||
      (input.media
        ? `Media recording "${fileName}" uploaded to private storage. Ready for Whisper transcription and Gemini summary.`
        : 'Meeting saved in PostgreSQL. Upload audio or run transcription to generate an AI brief.');

    const { error: summaryError } = await client.from('summaries').insert({
      meeting_id: createdMeeting.id,
      preview_text: previewText,
      executive_summary: [
        previewText,
        'Your recording reference and participant roster are persisted. Transcribe audio to unlock Gemini insights.',
      ],
      key_decisions: [
        'Workspace persisted to Supabase PostgreSQL under your authenticated profile.',
      ],
    });

    if (summaryError && !isMissingRelationError(summaryError)) {
      throw new Error(summaryError.message);
    }

    const hostName = input.participants[0]?.name || 'Workspace Owner';

    const { error: actionError } = await client.from('action_items').insert({
      meeting_id: createdMeeting.id,
      task: 'Review staged meeting details ahead of transcription phase',
      owner_name: hostName,
      due_date_label: 'Upcoming',
      completed: false,
      source: 'manual',
    });

    if (actionError && !isMissingRelationError(actionError)) {
      throw new Error(actionError.message);
    }

    const hydrated = await fetchMeetingById(createdMeeting.id);
    if (!hydrated) {
      throw new Error('Meeting was created but could not be reloaded.');
    }
    return hydrated;
  } catch (err) {
    // Roll back cleanly so partial/orphaned meeting records or storage files do not remain.
    if (uploadedStoragePath) {
      try {
        await deleteMeetingMedia(uploadedStoragePath);
      } catch {
        // Best-effort storage rollback
      }
    }
    await deleteMeetingRowOnly(createdMeeting.id);
    throw err;
  }
}

export async function updateMeeting(
  meetingId: string,
  updates: UpdateMeetingInput
): Promise<Meeting> {
  const client = getSupabaseClient();
  const payload: Database['public']['Tables']['meetings']['Update'] = {};

  if (updates.title !== undefined) payload.title = updates.title.trim();
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.notes !== undefined) payload.notes = updates.notes.trim();
  if (updates.durationMinutes !== undefined) {
    payload.duration_minutes = Math.max(0, updates.durationMinutes);
  }

  const { data: updatedMeeting, error } = await client
    .from('meetings')
    .update(payload)
    .eq('id', meetingId)
    .select('summary_status')
    .single();

  if (error) {
    throw new Error(error.message);
  }

  // Preserve completed AI summaries; only update placeholder summary preview
  // when a meeting has not completed Gemini summarization yet.
  if (
    updates.notes !== undefined &&
    updatedMeeting?.summary_status !== 'completed'
  ) {
    const cleanNotes = updates.notes.trim();
    const { error: summaryErr } = await client
      .from('summaries')
      .update({
        preview_text:
          cleanNotes ||
          'No AI summary generated yet. Transcribe the meeting audio to generate a brief.',
      })
      .eq('meeting_id', meetingId);

    if (summaryErr && !isMissingRelationError(summaryErr)) {
      throw new Error(summaryErr.message);
    }
  }

  const refreshed = await fetchMeetingById(meetingId);
  if (!refreshed) {
    throw new Error('Updated meeting could not be retrieved.');
  }
  return refreshed;
}

export async function deleteMeeting(
  meetingId: string,
  mediaStoragePath?: string
): Promise<void> {
  const client = getSupabaseClient();

  let pathToRemove = mediaStoragePath?.trim() || '';
  if (!pathToRemove) {
    const { data } = await client
      .from('meetings')
      .select('media_storage_path')
      .eq('id', meetingId)
      .maybeSingle();
    pathToRemove = data?.media_storage_path?.trim() || '';
  }

  // Delete storage object BEFORE deleting the meeting row so the storage
  // DELETE RLS policy (which verifies meeting ownership) passes cleanly.
  if (pathToRemove) {
    try {
      await deleteMeetingMedia(pathToRemove);
    } catch {
      // Ignore if file was already absent or storage migration not yet applied
    }
  }

  const { error } = await client.from('meetings').delete().eq('id', meetingId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function toggleActionItem(
  actionItemId: string,
  completed: boolean
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('action_items')
    .update({ completed })
    .eq('id', actionItemId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function createActionItem(
  input: CreateActionItemInput
): Promise<ActionItem> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('action_items')
    .insert({
      meeting_id: input.meetingId,
      task: input.task.trim(),
      owner_name: input.owner.trim() || 'Unassigned',
      due_date_label: input.dueDate.trim() || 'TBD',
      completed: false,
      source: 'manual',
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to create action item.');
  }

  return {
    id: data.id,
    task: data.task,
    owner: data.owner_name,
    dueDate: data.due_date_label,
    completed: data.completed,
    source: data.source === 'ai' ? 'ai' : 'manual',
  };
}

export async function deleteActionItem(actionItemId: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('action_items')
    .delete()
    .eq('id', actionItemId);

  if (error) {
    throw new Error(error.message);
  }
}

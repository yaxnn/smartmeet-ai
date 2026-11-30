import {
  getAuthenticatedBearerToken,
  getBackendBaseUrl,
  parseBackendError,
} from '@/lib/backendApi';
import {
  disposeBrowserWhisperWorker,
  transcribeMediaInBrowser,
  type BrowserWhisperProgress,
} from '@/lib/browserWhisper';
import { formatTimestampMs } from '@/lib/browserAudioDecoder';
import { getSupabaseClient } from '@/lib/supabase';
import { createSignedMeetingMediaUrl } from '@/services/storageService';
import type { Json } from '@/types/database';
import type { TranscriptLine, TranscriptionStatus } from '@/types/meeting';

export type TranscriptionRuntimeMode = 'browser' | 'local';

export interface BackendTranscriptionSegment {
  id: string | null;
  segment_order: number;
  speaker_name: string;
  speaker_role: string;
  timestamp_label: string;
  start_ms: number;
  end_ms: number;
  content: string;
}

export interface BackendTranscriptionResponse {
  meeting_id: string;
  user_id: string;
  status: TranscriptionStatus;
  model: string;
  language: string;
  transcript_text: string;
  error_message: string | null;
  transcribed_at: string | null;
  duration_seconds: number | null;
  segments: BackendTranscriptionSegment[];
  temp_files_cleaned: boolean;
}

export interface StartTranscriptionOptions {
  model?: string;
  language?: string;
  signal?: AbortSignal;
  onProgress?: (progress: BrowserWhisperProgress & { saving?: boolean }) => void;
}

export class TranscriptionCancelledError extends Error {
  constructor(message = 'Transcription was cancelled.') {
    super(message);
    this.name = 'TranscriptionCancelledError';
  }
}

export class UncertainTranscriptionOutcomeError extends Error {
  constructor(
    message = 'Cancellation occurred while saving the transcript to Supabase and the final database state could not be confirmed. Refresh status before retrying.'
  ) {
    super(message);
    this.name = 'UncertainTranscriptionOutcomeError';
  }
}

export function isTranscriptionCancelledError(err: unknown): boolean {
  if (err instanceof TranscriptionCancelledError) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TranscriptionCancelledError') {
      return true;
    }
    return /\bcancell?ed\b/i.test(err.message);
  }
  return false;
}

function isRpcAbortLikeError(err: unknown): boolean {
  if (!err) return false;
  if (isTranscriptionCancelledError(err)) return true;
  if (typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message || '');
    return /abort|cancell?ed/i.test(msg);
  }
  return false;
}

let cachedResolvedMode: TranscriptionRuntimeMode | null = null;
let modeProbePromise: Promise<TranscriptionRuntimeMode> | null = null;
const activeBrowserMeetingRuns = new Set<string>();

function readExplicitFrontendMode(): TranscriptionRuntimeMode | null {
  const raw = import.meta.env.VITE_TRANSCRIPTION_MODE;
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'browser' || normalized === 'local') {
    return normalized;
  }
  return null;
}

export function peekTranscriptionMode(): TranscriptionRuntimeMode {
  return readExplicitFrontendMode() ?? cachedResolvedMode ?? 'browser';
}

export async function resolveTranscriptionMode(
  forceRefresh = false
): Promise<TranscriptionRuntimeMode> {
  const explicit = readExplicitFrontendMode();
  if (explicit) {
    cachedResolvedMode = explicit;
    return explicit;
  }

  if (!forceRefresh && cachedResolvedMode) {
    return cachedResolvedMode;
  }

  if (!forceRefresh && modeProbePromise) {
    return modeProbePromise;
  }

  modeProbePromise = (async () => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${getBackendBaseUrl()}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as { transcription_mode?: string };
        if (data.transcription_mode === 'local') {
          cachedResolvedMode = 'local';
          return 'local';
        }
        if (data.transcription_mode === 'browser') {
          cachedResolvedMode = 'browser';
          return 'browser';
        }
      }
    } catch {
      // Backend sleeping/unreachable: browser WASM runs fully client-side against Supabase
    } finally {
      globalThis.clearTimeout(timer);
      modeProbePromise = null;
    }
    return 'browser';
  })();

  return modeProbePromise;
}

export function mapBackendSegmentsToLines(
  segments: BackendTranscriptionSegment[]
): TranscriptLine[] {
  return segments.map((seg, idx) => ({
    id: seg.id || `seg-${seg.segment_order}-${idx}`,
    speaker: seg.speaker_name || 'Speaker',
    role: seg.speaker_role || 'Whisper Transcript',
    timestamp: seg.timestamp_label || '00:00',
    startMs: seg.start_ms,
    endMs: seg.end_ms,
    text: seg.content,
  }));
}

async function getOwnedMeetingSnapshot(meetingId: string) {
  const client = getSupabaseClient();
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) {
    throw new Error('You must be signed in to access meeting transcriptions.');
  }

  const userId = userData.user.id;
  const { data: row, error } = await client
    .from('meetings')
    .select(
      [
        'id',
        'user_id',
        'audio_file_name',
        'media_storage_path',
        'media_duration_seconds',
        'transcription_status',
        'transcription_error',
        'transcription_model',
        'transcription_language',
        'transcript_text',
        'transcribed_at',
      ].join(',')
    )
    .eq('id', meetingId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!row) {
    throw new Error(
      'Meeting not found or belongs to another account (protected by Row Level Security).'
    );
  }

  return {
    client,
    userId,
    meeting: row as unknown as {
      id: string;
      user_id: string;
      audio_file_name: string | null;
      media_storage_path: string | null;
      media_duration_seconds: number | null;
      transcription_status: string | null;
      transcription_error: string | null;
      transcription_model: string | null;
      transcription_language: string | null;
      transcript_text: string | null;
      transcribed_at: string | null;
    },
  };
}

function normalizeStatus(value: string | null | undefined): TranscriptionStatus {
  if (
    value === 'pending' ||
    value === 'processing' ||
    value === 'completed' ||
    value === 'failed'
  ) {
    return value;
  }
  return 'pending';
}

export async function fetchBrowserMeetingTranscription(
  meetingId: string
): Promise<BackendTranscriptionResponse> {
  const { client, userId, meeting } = await getOwnedMeetingSnapshot(meetingId);

  const { data: rows, error } = await client
    .from('transcripts')
    .select(
      'id,segment_order,speaker_name,speaker_role,timestamp_label,start_ms,end_ms,content'
    )
    .eq('meeting_id', meetingId)
    .order('segment_order', { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch transcript segments: ${error.message}`);
  }

  const segments: BackendTranscriptionSegment[] = (rows || []).map((row, idx) => {
    const startMs = typeof row.start_ms === 'number' ? row.start_ms : 0;
    const endMs = typeof row.end_ms === 'number' ? row.end_ms : startMs;
    return {
      id: row.id ?? null,
      segment_order: typeof row.segment_order === 'number' ? row.segment_order : idx,
      speaker_name: row.speaker_name || 'Speaker',
      speaker_role: row.speaker_role || 'Whisper Transcript',
      timestamp_label: row.timestamp_label || formatTimestampMs(startMs),
      start_ms: startMs,
      end_ms: endMs,
      content: row.content || '',
    };
  });

  const transcriptText =
    (meeting.transcript_text || '').trim() ||
    segments
      .map((s) => s.content.trim())
      .filter(Boolean)
      .join(' ');

  return {
    meeting_id: meeting.id,
    user_id: userId,
    status: normalizeStatus(meeting.transcription_status),
    model: meeting.transcription_model || '',
    language: meeting.transcription_language || 'auto',
    transcript_text: transcriptText,
    error_message: meeting.transcription_error || null,
    transcribed_at: meeting.transcribed_at || null,
    duration_seconds:
      typeof meeting.media_duration_seconds === 'number'
        ? meeting.media_duration_seconds
        : null,
    segments,
    temp_files_cleaned: true,
  };
}

export async function persistCompletedBrowserTranscription(params: {
  meetingId: string;
  model: string;
  language: string;
  transcriptText: string;
  durationSeconds: number;
  segments: BackendTranscriptionSegment[];
  signal?: AbortSignal;
  previousTranscribedAt?: string | null;
}): Promise<BackendTranscriptionResponse> {
  const {
    meetingId,
    model,
    language,
    transcriptText,
    durationSeconds,
    segments,
    signal,
    previousTranscribedAt,
  } = params;

  if (signal?.aborted) {
    throw new TranscriptionCancelledError();
  }

  const { client, meeting } = await getOwnedMeetingSnapshot(meetingId);
  const baselineTranscribedAt =
    previousTranscribedAt !== undefined
      ? previousTranscribedAt
      : (meeting.transcribed_at ?? null);

  if (signal?.aborted) {
    throw new TranscriptionCancelledError();
  }

  if (!Array.isArray(segments)) {
    throw new Error('Invalid transcript segments payload: expected an array.');
  }

  const normalizedRows: Json[] = [...segments]
    .sort((a, b) => a.segment_order - b.segment_order)
    .map((seg, idx) => {
      if (
        !seg ||
        typeof seg !== 'object' ||
        !Number.isFinite(seg.start_ms) ||
        !Number.isFinite(seg.end_ms)
      ) {
        throw new Error(
          `Invalid transcript segment at index ${idx}: numeric start_ms and end_ms are required.`
        );
      }
      if (seg.start_ms < 0 || seg.end_ms < seg.start_ms) {
        throw new Error(
          `Invalid transcript segment timestamps at index ${idx}: expected 0 <= start_ms <= end_ms.`
        );
      }
      const startMs = Math.round(seg.start_ms);
      const endMs = Math.round(seg.end_ms);
      return {
        speaker_name: seg.speaker_name || 'Speaker',
        speaker_role: seg.speaker_role || 'Whisper Transcript',
        timestamp_label: seg.timestamp_label || formatTimestampMs(startMs),
        segment_order: idx,
        start_ms: startMs,
        end_ms: endMs,
        content: typeof seg.content === 'string' ? seg.content.trim() : '',
      };
    })
    .filter((row) => row.content.length > 0);

  let rpcError: { message?: string } | null = null;
  let rpcThrown: unknown = null;

  try {
    let rpcQuery = client.rpc('replace_meeting_transcription', {
      p_meeting_id: meetingId,
      p_model: model,
      p_language: language,
      p_transcript_text: transcriptText,
      p_duration_seconds: durationSeconds > 0 ? durationSeconds : 0,
      p_segments: normalizedRows,
    });
    if (signal) {
      rpcQuery = rpcQuery.abortSignal(signal);
    }
    const res = await rpcQuery;
    rpcError = res.error;
  } catch (err) {
    rpcThrown = err;
  }

  const wasAborted =
    Boolean(signal?.aborted) || isRpcAbortLikeError(rpcThrown) || isRpcAbortLikeError(rpcError);

  if (wasAborted) {
    // Aborting an in-flight HTTP RPC leaves database outcome uncertain: PostgreSQL may have
    // committed before the client socket aborted, or rolled back cleanly. Refresh authoritative
    // state from Supabase before deciding whether to treat this as cancelled or committed.
    let refreshed: BackendTranscriptionResponse;
    try {
      refreshed = await fetchBrowserMeetingTranscription(meetingId);
    } catch {
      throw new UncertainTranscriptionOutcomeError();
    }

    const rpcReturnedSuccess = !rpcThrown && !rpcError;
    const rpcCommittedAfterBaseline =
      refreshed.status === 'completed' &&
      refreshed.transcribed_at !== null &&
      refreshed.transcribed_at !== baselineTranscribedAt;

    if (rpcReturnedSuccess || rpcCommittedAfterBaseline) {
      return refreshed;
    }

    throw new TranscriptionCancelledError();
  }

  if (rpcThrown) {
    const message =
      rpcThrown instanceof Error ? rpcThrown.message : 'Atomic transcript save failed.';
    throw new Error(`Transcription finished, but saving transcript failed: ${message}`);
  }

  if (rpcError) {
    throw new Error(
      `Transcription finished, but saving transcript failed: ${rpcError.message || 'Unknown RPC error.'}`
    );
  }

  return fetchBrowserMeetingTranscription(meetingId);
}

async function updateBrowserTranscriptionState(
  meetingId: string,
  userId: string,
  updates: {
    transcription_status: TranscriptionStatus;
    transcription_error?: string;
    transcription_model?: string;
  }
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('meetings')
    .update(updates)
    .eq('id', meetingId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Unable to update transcription status: ${error.message}`);
  }
}

export async function fetchMeetingTranscription(
  meetingId: string
): Promise<BackendTranscriptionResponse> {
  const mode = await resolveTranscriptionMode();
  if (mode === 'browser') {
    return fetchBrowserMeetingTranscription(meetingId);
  }

  const token = await getAuthenticatedBearerToken();
  const res = await fetch(
    `${getBackendBaseUrl()}/api/v1/transcriptions/${encodeURIComponent(meetingId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (!res.ok) {
    throw new Error(await parseBackendError(res));
  }

  return (await res.json()) as BackendTranscriptionResponse;
}

export async function startBrowserMeetingTranscription(
  meetingId: string,
  options: StartTranscriptionOptions = {}
): Promise<BackendTranscriptionResponse> {
  if (activeBrowserMeetingRuns.has(meetingId)) {
    throw new Error('Transcription is already running for this meeting.');
  }
  if (activeBrowserMeetingRuns.size > 0) {
    throw new Error(
      'Another browser transcription is already running. Cancel or wait for it to finish before starting a new one.'
    );
  }

  activeBrowserMeetingRuns.add(meetingId);
  let userId = '';
  let previousStatus: TranscriptionStatus = 'pending';
  let previousError = '';
  let previousModel = '';
  let didSetProcessingState = false;

  try {
    const owned = await getOwnedMeetingSnapshot(meetingId);
    userId = owned.userId;
    const meeting = owned.meeting;
    const storagePath = meeting.media_storage_path?.trim();
    if (!storagePath) {
      throw new Error(
        'No uploaded audio or video recording is attached to this meeting yet.'
      );
    }

    if (options.signal?.aborted) {
      throw new TranscriptionCancelledError();
    }

    previousStatus = normalizeStatus(meeting.transcription_status);
    previousError = meeting.transcription_error || '';
    previousModel = meeting.transcription_model || '';
    const previousTranscribedAt = meeting.transcribed_at ?? null;

    await updateBrowserTranscriptionState(meetingId, userId, {
      transcription_status: 'processing',
      transcription_error: '',
      ...(options.model ? { transcription_model: options.model } : {}),
    });
    didSetProcessingState = true;

    options.onProgress?.({
      stage: 'fetching_media',
      progress: 2,
      detail: 'Preparing private recording download...',
    });

    const signedUrl = await createSignedMeetingMediaUrl(storagePath, 1800);
    if (options.signal?.aborted) {
      throw new TranscriptionCancelledError();
    }

    const browserResult = await transcribeMediaInBrowser(
      {
        url: signedUrl,
        fileName: meeting.audio_file_name || 'recording.wav',
      },
      {
        model: options.model,
        language: options.language,
        signal: options.signal,
        onProgress: (progressEvent) => {
          options.onProgress?.(progressEvent);
        },
      }
    );

    if (options.signal?.aborted) {
      throw new TranscriptionCancelledError();
    }

    options.onProgress?.({
      stage: 'completed',
      progress: 99,
      detail: 'Saving timestamped transcript to Supabase...',
      fromCache: browserResult.from_cache,
      saving: true,
    });

    const persisted = await persistCompletedBrowserTranscription({
      meetingId,
      model: browserResult.model,
      language: browserResult.language,
      transcriptText: browserResult.transcript_text,
      durationSeconds: browserResult.duration_seconds,
      segments: browserResult.segments,
      signal: options.signal,
      previousTranscribedAt,
    });

    options.onProgress?.({
      stage: 'completed',
      progress: 100,
      detail: `Saved ${persisted.segments.length} timestamped segments.`,
      fromCache: browserResult.from_cache,
      saving: false,
    });

    return persisted;
  } catch (err) {
    if (err instanceof UncertainTranscriptionOutcomeError) {
      // Do not overwrite DB state when refresh could not confirm rollback vs commit.
      throw err;
    }

    if (isTranscriptionCancelledError(err)) {
      if (didSetProcessingState && userId) {
        await updateBrowserTranscriptionState(meetingId, userId, {
          transcription_status:
            previousStatus === 'processing' ? 'pending' : previousStatus,
          transcription_error: previousError,
          ...(previousModel ? { transcription_model: previousModel } : {}),
        }).catch(() => {});
      }
      throw new TranscriptionCancelledError();
    }

    const message =
      err instanceof Error ? err.message : 'Browser Whisper transcription failed.';
    if (didSetProcessingState && userId) {
      await updateBrowserTranscriptionState(meetingId, userId, {
        transcription_status: 'failed',
        transcription_error: message,
      }).catch(() => {});
    }
    throw err instanceof Error ? err : new Error(message);
  } finally {
    activeBrowserMeetingRuns.delete(meetingId);
  }
}

export async function startMeetingTranscription(
  meetingId: string,
  options: StartTranscriptionOptions = {}
): Promise<BackendTranscriptionResponse> {
  const mode = await resolveTranscriptionMode();
  if (mode === 'browser') {
    return startBrowserMeetingTranscription(meetingId, options);
  }

  const token = await getAuthenticatedBearerToken();
  const res = await fetch(
    `${getBackendBaseUrl()}/api/v1/transcriptions/${encodeURIComponent(meetingId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: options.model || undefined,
        language: options.language || undefined,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(await parseBackendError(res));
  }

  return (await res.json()) as BackendTranscriptionResponse;
}

export { disposeBrowserWhisperWorker };


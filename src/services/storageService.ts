import { getSupabaseClient } from '@/lib/supabase';

export const MEETING_MEDIA_BUCKET = 'meeting-media';

export interface UploadProgressEvent {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface UploadMeetingMediaParams {
  userId: string;
  meetingId: string;
  file: File;
  mimeType: string;
  sanitizedFileName: string;
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgressEvent) => void;
}

export interface UploadMeetingMediaResult {
  bucket: string;
  storagePath: string;
}

function encodeStoragePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function buildMeetingMediaPath(
  userId: string,
  meetingId: string,
  sanitizedFileName: string
): string {
  return `${userId}/${meetingId}/${sanitizedFileName}`;
}

/**
 * Uploads a File directly to the private Supabase Storage bucket `meeting-media`
 * using XMLHttpRequest so browser-native upload progress events are reported
 * truthfully (no simulated timers).
 */
export async function uploadMeetingMedia({
  userId,
  meetingId,
  file,
  mimeType,
  sanitizedFileName,
  signal,
  onProgress,
}: UploadMeetingMediaParams): Promise<UploadMeetingMediaResult> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Supabase environment variables are missing. Configure .env before uploading.'
    );
  }

  const client = getSupabaseClient();
  let {
    data: { session },
    error: sessionError,
  } = await client.auth.getSession();

  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
    const refreshed = await client.auth.refreshSession();
    if (!refreshed.error && refreshed.data.session) {
      session = refreshed.data.session;
    }
  }

  if (sessionError || !session?.access_token || !session.user?.id) {
    throw new Error('Your session has expired. Please sign in again to upload.');
  }

  if (session.user.id !== userId) {
    throw new Error(
      'Authenticated session user does not match the target upload folder.'
    );
  }

  const storagePath = buildMeetingMediaPath(
    session.user.id,
    meetingId,
    sanitizedFileName
  );
  const cleanUrl = supabaseUrl.replace(/\/+$/, '');
  const endpoint = `${cleanUrl}/storage/v1/object/${encodeURIComponent(
    MEETING_MEDIA_BUCKET
  )}/${encodeStoragePath(storagePath)}`;

  // Ensure the uploaded Blob carries a valid audio/video MIME type so private
  // bucket allowed_mime_types validation succeeds even if the OS omitted file.type.
  const uploadFile =
    file.type && file.type.trim().length > 0
      ? file
      : new File([file], sanitizedFileName, { type: mimeType });

  const formData = new FormData();
  formData.append('cacheControl', '3600');
  formData.append('', uploadFile);

  return new Promise<UploadMeetingMediaResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('apikey', supabaseAnonKey);
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('x-upsert', 'false');

    const handleAbort = () => {
      xhr.abort();
    };

    if (signal) {
      if (signal.aborted) {
        reject(new Error('Upload was cancelled.'));
        return;
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    const cleanupSignal = () => {
      signal?.removeEventListener('abort', handleAbort);
    };

    xhr.upload.onprogress = (event) => {
      if (!onProgress) return;
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const loaded = Math.min(event.loaded, total);
      const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      onProgress({
        loadedBytes: loaded,
        totalBytes: total,
        percent,
      });
    };

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.({
          loadedBytes: file.size,
          totalBytes: file.size,
          percent: 100,
        });
        resolve({
          bucket: MEETING_MEDIA_BUCKET,
          storagePath,
        });
        return;
      }

      let message = `Storage upload failed (HTTP ${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          message?: string;
          error?: string;
          msg?: string;
        };
        message = parsed.message || parsed.error || parsed.msg || message;
      } catch {
        // Preserve HTTP status fallback
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(
        new Error(
          'Network error while uploading media to Supabase Storage. Please check your connection and try again.'
        )
      );
    };

    xhr.onabort = () => {
      cleanupSignal();
      reject(new Error('Upload was cancelled.'));
    };

    xhr.send(formData);
  });
}

export async function deleteMeetingMedia(storagePath: string): Promise<void> {
  if (!storagePath.trim()) return;
  const client = getSupabaseClient();
  const { error } = await client.storage
    .from(MEETING_MEDIA_BUCKET)
    .remove([storagePath]);

  if (error) {
    throw new Error(error.message);
  }
}

export async function createSignedMeetingMediaUrl(
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.storage
    .from(MEETING_MEDIA_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message || 'Unable to generate signed playback URL.'
    );
  }

  return data.signedUrl;
}

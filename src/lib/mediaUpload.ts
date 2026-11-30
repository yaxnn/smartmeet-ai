export type SupportedMediaFormat = 'MP3' | 'WAV' | 'M4A' | 'MP4' | 'MOV';

export type MediaKind = 'audio' | 'video';

export interface SelectedMediaFile {
  file: File;
  name: string;
  format: SupportedMediaFormat;
  kind: MediaKind;
  sizeBytes: number;
  mimeType: string;
  durationSeconds: number | null;
  metadataStatus: 'loading' | 'ready' | 'unavailable';
}

interface FormatSpec {
  format: SupportedMediaFormat;
  kind: MediaKind;
  extensions: string[];
  mimeTypes: string[];
}

export const SUPPORTED_MEDIA_SPECS: FormatSpec[] = [
  {
    format: 'MP3',
    kind: 'audio',
    extensions: ['.mp3'],
    mimeTypes: ['audio/mpeg', 'audio/mp3'],
  },
  {
    format: 'WAV',
    kind: 'audio',
    extensions: ['.wav'],
    mimeTypes: ['audio/wav', 'audio/wave', 'audio/x-wav', 'audio/vnd.wave'],
  },
  {
    format: 'M4A',
    kind: 'audio',
    extensions: ['.m4a'],
    mimeTypes: ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'],
  },
  {
    format: 'MP4',
    kind: 'video',
    extensions: ['.mp4'],
    mimeTypes: ['video/mp4', 'application/mp4'],
  },
  {
    format: 'MOV',
    kind: 'video',
    extensions: ['.mov'],
    mimeTypes: ['video/quicktime'],
  },
];

export const SUPPORTED_FORMAT_LABELS: SupportedMediaFormat[] = [
  'MP3',
  'WAV',
  'M4A',
  'MP4',
  'MOV',
];

export const MEDIA_ACCEPT_ATTRIBUTE =
  '.mp3,.wav,.m4a,.mp4,.mov,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,video/mp4,video/quicktime';

const DEFAULT_MAX_UPLOAD_MB = 250;

function resolveMaxUploadMb(): number {
  const raw = import.meta.env.VITE_MAX_UPLOAD_MB;
  if (!raw) return DEFAULT_MAX_UPLOAD_MB;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_UPLOAD_MB;
}

export const MAX_MEDIA_FILE_SIZE_MB = resolveMaxUploadMb();
export const MAX_MEDIA_FILE_SIZE_BYTES = MAX_MEDIA_FILE_SIZE_MB * 1024 * 1024;

export function resolveMediaMimeType(
  file: File,
  format: SupportedMediaFormat
): string {
  const rawType = file.type.trim().toLowerCase();
  if (rawType) {
    return rawType;
  }
  const spec = SUPPORTED_MEDIA_SPECS.find((s) => s.format === format);
  return spec?.mimeTypes[0] ?? 'application/octet-stream';
}

export function sanitizeStorageFileName(fileName: string): string {
  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const baseRaw = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const extRaw = lastDot > 0 ? trimmed.slice(lastDot).toLowerCase() : '';

  const safeBase = baseRaw
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  const safeExt = extRaw.replace(/[^a-z0-9.]/g, '');
  return `${safeBase || 'recording'}${safeExt}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export type MediaValidationResult =
  | {
      ok: true;
      format: SupportedMediaFormat;
      kind: MediaKind;
    }
  | {
      ok: false;
      error: string;
    };

export function validateMediaFile(
  file: File,
  maxBytes: number = MAX_MEDIA_FILE_SIZE_BYTES
): MediaValidationResult {
  if (file.size === 0) {
    return {
      ok: false,
      error: `"${file.name}" is empty (0 bytes). Please choose a valid recording.`,
    };
  }

  const lowerName = file.name.toLowerCase();
  const extMatch = SUPPORTED_MEDIA_SPECS.find((spec) =>
    spec.extensions.some((ext) => lowerName.endsWith(ext))
  );

  const normalizedMime = file.type.toLowerCase().trim();
  const mimeMatch = normalizedMime
    ? SUPPORTED_MEDIA_SPECS.find((spec) => spec.mimeTypes.includes(normalizedMime))
    : undefined;

  if (!extMatch) {
    return {
      ok: false,
      error: `Unsupported file format for "${file.name}". Please select an MP3, WAV, M4A, MP4, or MOV file.`,
    };
  }

  // If browser reports a non-empty MIME type, ensure it is audio/video compatible and not e.g. text/plain or application/pdf
  if (
    normalizedMime &&
    !mimeMatch &&
    !normalizedMime.startsWith('audio/') &&
    !normalizedMime.startsWith('video/')
  ) {
    return {
      ok: false,
      error: `"${file.name}" has an unsupported MIME type (${normalizedMime}). Please choose an MP3, WAV, M4A, MP4, or MOV file.`,
    };
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `"${file.name}" (${formatFileSize(file.size)}) exceeds the ${maxMb} MB file size limit.`,
    };
  }

  return {
    ok: true,
    format: extMatch.format,
    kind: extMatch.kind,
  };
}

export function extractMediaDuration(
  file: File,
  kind: MediaKind
): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve(null);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const element = document.createElement(kind === 'video' ? 'video' : 'audio');
    element.preload = 'metadata';

    let settled = false;
    const cleanup = (result: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      element.onloadedmetadata = null;
      element.onerror = null;
      element.removeAttribute('src');
      element.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => cleanup(null), 4000);

    element.onloadedmetadata = () => {
      const dur = element.duration;
      cleanup(Number.isFinite(dur) && dur > 0 ? dur : null);
    };

    element.onerror = () => cleanup(null);
    element.src = objectUrl;
  });
}

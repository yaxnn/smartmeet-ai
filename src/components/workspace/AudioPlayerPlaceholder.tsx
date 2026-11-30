import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Lock, Pause, Play, Volume2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatFileSize } from '@/lib/mediaUpload';
import { createSignedMeetingMediaUrl } from '@/services/storageService';
import { cn } from '@/lib/utils';

interface AudioPlayerPlaceholderProps {
  fileName: string;
  duration: string;
  mediaStoragePath?: string;
  mediaFormat?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
}

const BARS = [
  28, 42, 66, 38, 78, 52, 86, 48, 60, 92, 44, 70, 56, 36, 74, 62, 46, 84, 54,
  38, 66, 50, 72, 42, 60, 48, 34, 56, 40, 28,
];

export function AudioPlayerPlaceholder({
  fileName,
  duration,
  mediaStoragePath,
  mediaFormat,
  mediaMimeType,
  mediaSizeBytes,
}: AudioPlayerPlaceholderProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loadingSignedUrl, setLoadingSignedUrl] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  useEffect(() => {
    setSignedUrl(null);
    setMediaError(null);
    setIsPlaying(false);
  }, [mediaStoragePath]);

  const isVideo =
    mediaMimeType?.startsWith('video/') ||
    mediaFormat === 'MP4' ||
    mediaFormat === 'MOV';

  const handleLoadPrivateMedia = async () => {
    if (!mediaStoragePath) return;
    setLoadingSignedUrl(true);
    setMediaError(null);
    try {
      const url = await createSignedMeetingMediaUrl(mediaStoragePath, 3600);
      setSignedUrl(url);
    } catch (err) {
      setMediaError(
        err instanceof Error
          ? err.message
          : 'Unable to authorize private media playback.'
      );
    } finally {
      setLoadingSignedUrl(false);
    }
  };

  if (mediaStoragePath) {
    return (
      <div className="rounded-2xl border border-border bg-surface-warm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-medium text-ink">{fileName}</p>
              <Badge variant="sage">
                <Lock className="h-3 w-3" />
                <span>Private Storage</span>
              </Badge>
              {mediaFormat && <Badge variant="slate">{mediaFormat}</Badge>}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
              {mediaSizeBytes ? `${formatFileSize(mediaSizeBytes)} · ` : ''}
              Duration: {duration}
            </p>
          </div>

          {!signedUrl && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleLoadPrivateMedia()}
              disabled={loadingSignedUrl}
            >
              {loadingSignedUrl ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Authorizing...</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-coral-600" />
                  <span>Load Private Playback</span>
                </>
              )}
            </Button>
          )}
        </div>

        {mediaError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-coral-300 bg-coral-50 px-3 py-2 text-xs text-coral-700"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{mediaError}</span>
          </div>
        )}

        {signedUrl &&
          (isVideo ? (
            <video
              controls
              preload="metadata"
              src={signedUrl}
              className="max-h-72 w-full rounded-xl border border-border bg-[#171B22]"
            />
          ) : (
            <audio controls preload="metadata" src={signedUrl} className="w-full" />
          ))}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface-warm p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            aria-label={isPlaying ? 'Pause preview playback' : 'Play preview playback'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full coral-gradient text-white shadow-coral transition-transform active:scale-95"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium text-ink">{fileName}</p>
              <Badge variant="slate" className="hidden sm:inline-flex">
                No Uploaded Media
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
              {isPlaying ? 'Preview · 04:12' : 'No media attached'} / {duration}
            </p>
          </div>
        </div>

        <div className="hidden items-center gap-2 text-xs text-ink-muted sm:flex">
          <Volume2 className="h-4 w-4" />
          <span>Audio Preview</span>
        </div>
      </div>

      <div className="mt-4 flex h-10 items-center gap-1">
        {BARS.map((height, idx) => (
          <span
            key={idx}
            style={{ height: `${Math.round(height * 0.38)}px` }}
            className={cn(
              'flex-1 rounded-full transition-colors duration-300',
              idx < (isPlaying ? 15 : 8)
                ? 'bg-coral-500'
                : 'bg-ink/15'
            )}
          />
        ))}
      </div>
    </div>
  );
}

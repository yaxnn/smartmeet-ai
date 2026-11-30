import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Mic2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { BrowserWhisperProgress } from '@/lib/browserWhisper';
import { cn, formatInitials } from '@/lib/utils';
import type { TranscriptionRuntimeMode } from '@/services/transcriptionService';
import type { TranscriptLine, TranscriptionStatus } from '@/types/meeting';

interface TranscriptPlaceholderProps {
  lines: TranscriptLine[];
  transcriptText?: string;
  transcriptionStatus?: TranscriptionStatus;
  transcriptionError?: string;
  transcriptionModel?: string;
  transcriptionLanguage?: string;
  transcriptionMode?: TranscriptionRuntimeMode;
  transcriptionProgress?: BrowserWhisperProgress & { saving?: boolean };
  hasUploadedMedia: boolean;
  isTranscribing: boolean;
  hasActiveOtherTranscription?: boolean;
  hydratingTranscript?: boolean;
  highlightedTimestamp?: string | null;
  onStartTranscription: (options: { model: string }) => Promise<void>;
  onCancelTranscription?: () => void;
  onRefreshStatus: () => Promise<void>;
}

const LOCAL_WHISPER_MODEL_OPTIONS = [
  { value: 'base', label: 'Base (Multilingual · Default)' },
  { value: 'tiny', label: 'Tiny (Fastest)' },
  { value: 'small', label: 'Small (Higher Accuracy)' },
  { value: 'medium', label: 'Medium (Best Local Accuracy)' },
];

const BROWSER_WHISPER_MODEL_OPTIONS = [
  { value: 'tiny', label: 'Tiny · Quantized (~32 MB · Default)' },
  { value: 'base', label: 'Base · Quantized (~60 MB · Higher Accuracy)' },
];

function resolveSelectedModel(
  mode: TranscriptionRuntimeMode,
  storedModel?: string
): string {
  const normalized = (storedModel || '').trim().toLowerCase();
  if (mode === 'browser') {
    if (normalized.startsWith('base')) return 'base';
    return 'tiny';
  }
  if (
    normalized === 'base' ||
    normalized === 'tiny' ||
    normalized === 'small' ||
    normalized === 'medium'
  ) {
    return normalized;
  }
  return 'base';
}

function getProgressStageLabel(
  progress?: BrowserWhisperProgress & { saving?: boolean }
): string {
  if (!progress) return 'Processing audio...';
  if (progress.saving) return 'Saving to Supabase';
  switch (progress.stage) {
    case 'fetching_media':
      return 'Downloading recording';
    case 'decoding_audio':
      return 'Resampling to 16 kHz mono';
    case 'downloading_model':
      return progress.fromCache ? 'Loading cached model' : 'Downloading Whisper model';
    case 'initializing_wasm':
      return 'Initializing Whisper WASM';
    case 'transcribing':
      return 'Transcribing in browser';
    case 'completed':
      return 'Completed';
    default:
      return 'Processing';
  }
}

function getStatusBadge(status: TranscriptionStatus) {
  switch (status) {
    case 'completed':
      return { variant: 'sage' as const, label: 'Completed' };
    case 'processing':
      return { variant: 'amber' as const, label: 'Processing' };
    case 'failed':
      return { variant: 'coral' as const, label: 'Failed' };
    case 'pending':
    default:
      return { variant: 'slate' as const, label: 'Pending' };
  }
}

export function TranscriptPlaceholder({
  lines,
  transcriptText,
  transcriptionStatus = 'pending',
  transcriptionError,
  transcriptionModel,
  transcriptionLanguage,
  transcriptionMode = 'browser',
  transcriptionProgress,
  hasUploadedMedia,
  isTranscribing,
  hasActiveOtherTranscription = false,
  hydratingTranscript = false,
  highlightedTimestamp,
  onStartTranscription,
  onCancelTranscription,
  onRefreshStatus,
}: TranscriptPlaceholderProps) {
  const [filter, setFilter] = useState('');
  const [selectedModel, setSelectedModel] = useState(() =>
    resolveSelectedModel(transcriptionMode, transcriptionModel)
  );
  const [viewMode, setViewMode] = useState<'segments' | 'full'>('segments');
  const [requestError, setRequestError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (isTranscribing) return;
    setSelectedModel(resolveSelectedModel(transcriptionMode, transcriptionModel));
  }, [isTranscribing, transcriptionMode, transcriptionModel]);

  useEffect(() => {
    if (!highlightedTimestamp) return;
    setViewMode('segments');
    setFilter('');
    const target = rowRefs.current[highlightedTimestamp];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedTimestamp]);

  const effectiveStatus: TranscriptionStatus = isTranscribing
    ? 'processing'
    : transcriptionStatus;
  const statusBadge = getStatusBadge(effectiveStatus);
  const modelOptions =
    transcriptionMode === 'browser'
      ? BROWSER_WHISPER_MODEL_OPTIONS
      : LOCAL_WHISPER_MODEL_OPTIONS;
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round(transcriptionProgress?.progress ?? 0))
  );

  const filtered = lines.filter((line) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      line.speaker.toLowerCase().includes(q) ||
      line.text.toLowerCase().includes(q) ||
      line.timestamp.toLowerCase().includes(q)
    );
  });

  const handleTranscribe = async () => {
    setRequestError(null);
    try {
      await onStartTranscription({ model: selectedModel });
    } catch (err) {
      setRequestError(
        err instanceof Error
          ? err.message
          : 'Unable to transcribe this meeting.'
      );
    }
  };

  const handleRefresh = async () => {
    setRequestError(null);
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } catch (err) {
      setRequestError(
        err instanceof Error
          ? err.message
          : 'Unable to refresh transcription status.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const activeError =
    requestError || (effectiveStatus === 'failed' ? transcriptionError : null);

  return (
    <div className="space-y-4">
      {/* Whisper.cpp Transcription Control Header */}
      <Card tone="muted" className="p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Mic2 className="h-4 w-4 shrink-0 text-coral-600" />
              <span className="text-sm font-semibold text-ink">
                Whisper.cpp Transcription
              </span>
              <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
              <Badge variant="slate">
                {transcriptionMode === 'browser' ? 'Browser WASM' : 'Local Native'}
              </Badge>
              {transcriptionModel && (
                <Badge variant="slate">Model: {transcriptionModel}</Badge>
              )}
              {transcriptionLanguage && (
                <Badge variant="slate">
                  Lang: {transcriptionLanguage.toUpperCase()}
                </Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">
              {!hasUploadedMedia
                ? 'Attach and upload an MP3, WAV, M4A, MP4, or MOV recording to transcribe with Whisper.cpp.'
                : effectiveStatus === 'processing'
                  ? transcriptionMode === 'browser'
                    ? 'Decoding 16 kHz mono audio and running Whisper.cpp WebAssembly inside your browser.'
                    : 'Normalizing audio to 16 kHz mono WAV and running local Whisper.cpp transcription...'
                  : effectiveStatus === 'completed'
                    ? 'Timestamped segments are persisted in Supabase. You can re-run with another model anytime.'
                    : transcriptionMode === 'browser'
                      ? 'Runs privately in your browser using single-threaded Whisper.cpp WASM with IndexedDB model caching.'
                      : 'Extract 16 kHz mono audio and generate timestamped transcript segments locally.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Select Whisper model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              disabled={effectiveStatus === 'processing' || !hasUploadedMedia}
              className="h-9 rounded-xl border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-ink focus:border-coral-400 focus:outline-none disabled:opacity-50"
            >
              {modelOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              title="Sync transcription status from Supabase"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </Button>

            {isTranscribing && onCancelTranscription ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onCancelTranscription}
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={() => void handleTranscribe()}
                disabled={
                  !hasUploadedMedia ||
                  effectiveStatus === 'processing' ||
                  (transcriptionMode === 'browser' && hasActiveOtherTranscription)
                }
              >
                {effectiveStatus === 'processing' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Transcribing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {effectiveStatus === 'completed' || effectiveStatus === 'failed'
                        ? 'Re-run Transcription'
                        : 'Transcribe Audio'}
                    </span>
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        {isTranscribing && transcriptionProgress && (
          <div className="mt-4 space-y-2 border-t border-border pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-medium text-ink">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-coral-600" />
                <span>{getProgressStageLabel(transcriptionProgress)}</span>
                {transcriptionProgress.fromCache && (
                  <Badge variant="sage">Cached Model</Badge>
                )}
              </div>
              <span className="font-semibold tabular-nums text-coral-600">
                {progressPercent}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              aria-label="Transcription progress"
              className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated"
            >
              <div
                className="h-full rounded-full bg-coral-500 transition-[width] duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <p className="text-[11px] text-ink-muted">
              {transcriptionProgress.detail}
            </p>
          </div>
        )}

        {!isTranscribing &&
          hasActiveOtherTranscription &&
          transcriptionMode === 'browser' && (
            <p className="mt-3 text-[11px] text-ink-muted">
              Another meeting is currently running browser Whisper transcription. Wait for it to finish or cancel it first.
            </p>
          )}
      </Card>

      {activeError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-coral-300 bg-coral-50 px-4 py-3 text-xs font-medium text-coral-700"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{activeError}</span>
          </div>
          {hasUploadedMedia &&
            effectiveStatus !== 'processing' &&
            !(transcriptionMode === 'browser' && hasActiveOtherTranscription) && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleTranscribe()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            )}
        </div>
      )}

      {effectiveStatus === 'completed' && lines.length > 0 && (
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter transcript by timestamp or keyword..."
              leadingIcon={<Search className="h-4 w-4" />}
            />
          </div>

          <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setViewMode('segments')}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                viewMode === 'segments'
                  ? 'bg-surface-elevated text-ink shadow-soft'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Timestamped ({lines.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('full')}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                viewMode === 'full'
                  ? 'bg-surface-elevated text-ink shadow-soft'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Full Text
            </button>
          </div>
        </div>
      )}

      {hydratingTranscript && lines.length === 0 ? (
        <Card tone="elevated" className="p-10 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-coral-600" />
          <p className="mt-3 text-sm font-medium text-ink">
            Loading transcript segments...
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Fetching full transcript data for this meeting workspace.
          </p>
        </Card>
      ) : effectiveStatus === 'processing' && lines.length === 0 ? (
        <Card tone="elevated" className="p-10 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-coral-600" />
          <p className="mt-3 text-sm font-medium text-ink">
            Transcribing meeting audio with Whisper.cpp...
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Longer recordings can take a few minutes depending on duration and selected model.
          </p>
        </Card>
      ) : viewMode === 'full' && effectiveStatus === 'completed' ? (
        <Card tone="elevated" className="p-6">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#1F6B47]" />
              Full Transcription Text
            </span>
            <span className="text-xs text-ink-muted tabular-nums">
              {lines.length} segments
            </span>
          </div>
          <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">
            {transcriptText || lines.map((line) => line.text).join(' ')}
          </p>
        </Card>
      ) : lines.length === 0 ? (
        <Card tone="elevated" className="p-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-surface-warm text-ink-muted">
            <Clock className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-ink">
            {effectiveStatus === 'failed'
              ? 'Transcription failed'
              : 'No transcript generated yet'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            {hasUploadedMedia
              ? 'Click "Transcribe Audio" above to extract 16 kHz mono WAV and generate timestamped Whisper.cpp segments.'
              : 'This meeting does not have an uploaded audio or video recording attached yet.'}
          </p>
        </Card>
      ) : (
        <Card tone="elevated" className="divide-y divide-border overflow-hidden p-0">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-ink-muted">
              No transcript segments match "{filter}".
            </div>
          ) : (
            filtered.map((line) => {
              const isHighlighted =
                Boolean(highlightedTimestamp) &&
                line.timestamp.trim() === highlightedTimestamp?.trim();
              return (
                <div
                  key={line.id}
                  ref={(el) => {
                    const key = line.timestamp.trim();
                    if (key && !rowRefs.current[key]) {
                      rowRefs.current[key] = el;
                    }
                  }}
                  className={cn(
                    'flex flex-col gap-2 p-5 transition-colors hover:bg-surface/80 sm:flex-row sm:gap-5',
                    isHighlighted && 'bg-coral-50/75 ring-1 ring-inset ring-coral-300'
                  )}
                >
                  <div className="flex w-44 shrink-0 items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-canvas text-xs font-semibold text-ink">
                      {formatInitials(line.speaker)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {line.speaker}
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">{line.role}</p>
                    </div>
                  </div>

                  <div className="flex-1">
                    <span
                      className={cn(
                        'inline-block rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums',
                        isHighlighted
                          ? 'bg-coral-100 text-coral-700'
                          : 'bg-canvas text-ink-muted'
                      )}
                    >
                      {line.timestamp}
                    </span>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                      {line.text}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </Card>
      )}
    </div>
  );
}

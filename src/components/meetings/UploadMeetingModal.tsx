import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileAudio,
  FileVideo,
  HardDrive,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  extractMediaDuration,
  formatFileSize,
  formatMediaDuration,
  MAX_MEDIA_FILE_SIZE_BYTES,
  MAX_MEDIA_FILE_SIZE_MB,
  MEDIA_ACCEPT_ATTRIBUTE,
  resolveMediaMimeType,
  sanitizeStorageFileName,
  SUPPORTED_FORMAT_LABELS,
  validateMediaFile,
  type SelectedMediaFile,
} from '@/lib/mediaUpload';
import { cn } from '@/lib/utils';
import type {
  CreateMeetingWithMediaInput,
  UploadLifecycleStage,
} from '@/services/meetingsService';
import type { UploadProgressEvent } from '@/services/storageService';
import type { Meeting, MeetingCategory } from '@/types/meeting';

interface UploadMeetingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateMeeting: (input: CreateMeetingWithMediaInput) => Promise<Meeting>;
  onOpenWorkspace: (meetingId: string) => void;
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
}

const CATEGORIES: MeetingCategory[] = ['Product', 'Design', 'Engineering', 'Customer'];

export function UploadMeetingModal({
  open,
  onOpenChange,
  onCreateMeeting,
  onOpenWorkspace,
  initialFile = null,
  onConsumeInitialFile,
}: UploadMeetingModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeSelectionIdRef = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const submitLockRef = useRef(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MeetingCategory>('Product');
  const [participantsRaw, setParticipantsRaw] = useState('Elena Vance, Marcus Chen');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [durationTouched, setDurationTouched] = useState(false);
  const [notes, setNotes] = useState('');

  const [selectedMedia, setSelectedMedia] = useState<SelectedMediaFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadStage, setUploadStage] = useState<UploadLifecycleStage | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressEvent | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedMeeting, setCompletedMeeting] = useState<Meeting | null>(null);

  const resetForm = useCallback(() => {
    activeSelectionIdRef.current += 1;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    submitLockRef.current = false;

    setTitle('');
    setCategory('Product');
    setParticipantsRaw('Elena Vance, Marcus Chen');
    setDurationMinutes('30');
    setDurationTouched(false);
    setNotes('');
    setSelectedMedia(null);
    setFileError(null);
    setIsDragging(false);
    setSubmitting(false);
    setUploadStage(null);
    setUploadProgress(null);
    setSubmitError(null);
    setCompletedMeeting(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleFileSelection = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      if (files.length > 1) {
        setFileError('Please select or drop one audio or video file at a time.');
        return;
      }

      const file = files[0];
      const validation = validateMediaFile(file, MAX_MEDIA_FILE_SIZE_BYTES);

      if (!validation.ok) {
        setFileError(validation.error);
        return;
      }

      setFileError(null);
      setSubmitError(null);
      const selectionId = ++activeSelectionIdRef.current;
      const resolvedMime = resolveMediaMimeType(file, validation.format);

      setSelectedMedia({
        file,
        name: file.name,
        format: validation.format,
        kind: validation.kind,
        sizeBytes: file.size,
        mimeType: resolvedMime,
        durationSeconds: null,
        metadataStatus: 'loading',
      });

      const detectedSeconds = await extractMediaDuration(file, validation.kind);
      if (activeSelectionIdRef.current !== selectionId) {
        return;
      }

      setSelectedMedia((prev) => {
        if (!prev || prev.file !== file) return prev;
        return {
          ...prev,
          durationSeconds: detectedSeconds,
          metadataStatus: detectedSeconds !== null ? 'ready' : 'unavailable',
        };
      });

      if (detectedSeconds !== null && !durationTouched) {
        const roundedMinutes = Math.max(1, Math.round(detectedSeconds / 60));
        setDurationMinutes(String(roundedMinutes));
      }
    },
    [durationTouched]
  );

  useEffect(() => {
    if (open && initialFile) {
      void handleFileSelection([initialFile]);
      onConsumeInitialFile?.();
    }
  }, [handleFileSelection, initialFile, onConsumeInitialFile, open]);

  const handleRemoveFile = () => {
    if (submitting) return;
    activeSelectionIdRef.current += 1;
    setSelectedMedia(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleOpenFilePicker = () => {
    if (submitting) return;
    fileInputRef.current?.click();
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;

    submitLockRef.current = true;
    setSubmitError(null);
    setUploadProgress(null);

    const cleanTitle = title.trim() || 'Untitled Strategy Sync';
    const fileName = selectedMedia?.name || 'No media attached';
    const participantNames = participantsRaw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    const tones: Array<'coral' | 'slate' | 'sage' | 'amber'> = [
      'coral',
      'slate',
      'sage',
      'amber',
    ];

    const parsedDuration = Number.parseInt(durationMinutes, 10);
    const abortController = new AbortController();
    uploadAbortRef.current = abortController;

    const payload: CreateMeetingWithMediaInput = {
      title: cleanTitle,
      category,
      audioFileName: fileName,
      notes: notes.trim(),
      durationMinutes: Number.isNaN(parsedDuration) ? 0 : Math.max(0, parsedDuration),
      participants: (participantNames.length > 0
        ? participantNames
        : ['Workspace Owner']
      ).map((name, idx) => ({
        id: `p-${idx + 1}`,
        name,
        role: idx === 0 ? 'Host' : 'Participant',
        tone: tones[idx % tones.length],
      })),
      media: selectedMedia
        ? {
            file: selectedMedia.file,
            format: selectedMedia.format,
            mimeType: selectedMedia.mimeType,
            sizeBytes: selectedMedia.sizeBytes,
            durationSeconds: selectedMedia.durationSeconds,
            sanitizedFileName: sanitizeStorageFileName(selectedMedia.name),
          }
        : undefined,
      signal: abortController.signal,
      onStageChange: (stage) => {
        setUploadStage(stage);
      },
      onUploadProgress: (progress) => {
        setUploadProgress(progress);
      },
    };

    setSubmitting(true);
    try {
      const created = await onCreateMeeting(payload);
      setCompletedMeeting(created);
      setUploadStage(null);
    } catch (err) {
      setUploadStage(null);
      setUploadProgress(null);
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Unable to upload media and save meeting.'
      );
    } finally {
      uploadAbortRef.current = null;
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const SelectedMediaIcon =
    selectedMedia?.kind === 'video' ? FileVideo : FileAudio;

  const stageLabel =
    uploadStage === 'creating_record'
      ? 'Creating meeting record...'
      : uploadStage === 'uploading_media'
        ? 'Uploading file to private Supabase Storage...'
        : uploadStage === 'saving_metadata'
          ? 'Saving storage path & metadata...'
          : 'Saving...';

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (submitting) return;
        if (!next) resetForm();
        onOpenChange(next);
      }}
      title={completedMeeting ? 'Meeting Saved' : 'Upload Audio or Video'}
      description={
        completedMeeting
          ? 'Your meeting record and private media status are confirmed.'
          : 'Select a recording to upload into private Supabase Storage and create a meeting workspace.'
      }
      className="max-w-xl"
    >
      {completedMeeting ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#C6E3D2] bg-[#EAF4EE] p-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1F6B47]" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#1F6B47]">
                  {completedMeeting.mediaStoragePath
                    ? 'Media uploaded & meeting saved'
                    : 'Meeting record saved'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#1F6B47]/90">
                  <span className="font-medium">{completedMeeting.title}</span> is
                  stored in PostgreSQL under your private account.
                </p>
              </div>
            </div>
          </div>

          {completedMeeting.mediaStoragePath && (
            <div className="rounded-2xl border border-border bg-surface-elevated p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">Private Storage Location</span>
                <Badge variant="sage">
                  <Lock className="h-3 w-3" />
                  <span>{completedMeeting.mediaStorageBucket ?? 'meeting-media'}</span>
                </Badge>
              </div>
              <p className="mt-2 break-all font-mono text-[11px] text-ink-secondary">
                {completedMeeting.mediaStoragePath}
              </p>
              <div className="mt-2 flex flex-wrap gap-3 text-ink-muted tabular-nums">
                {completedMeeting.mediaFormat && (
                  <span>Format: {completedMeeting.mediaFormat}</span>
                )}
                {completedMeeting.mediaSizeBytes ? (
                  <span>Size: {formatFileSize(completedMeeting.mediaSizeBytes)}</span>
                ) : null}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                resetForm();
                onOpenChange(false);
              }}
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={() => {
                const id = completedMeeting.id;
                resetForm();
                onOpenChange(false);
                onOpenWorkspace(id);
              }}
            >
              <span>Open Workspace</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-coral-300 bg-coral-50 px-3.5 py-2.5 text-xs font-medium text-coral-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept={MEDIA_ACCEPT_ATTRIBUTE}
            className="sr-only"
            disabled={submitting}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleFileSelection(e.target.files);
              }
              e.target.value = '';
            }}
          />

          {/* Dropzone / Selected Media Preview */}
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              if (!submitting) setIsDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!submitting) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (submitting) return;
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                void handleFileSelection(e.dataTransfer.files);
              }
            }}
            className={cn(
              'rounded-2xl border transition-all',
              selectedMedia
                ? 'border-border-strong bg-surface-elevated p-4'
                : 'border-dashed p-5 text-center',
              isDragging
                ? 'border-coral-500 bg-coral-50/70 ring-4 ring-coral-500/10'
                : !selectedMedia &&
                    'border-border-strong bg-surface-elevated hover:border-coral-400 hover:bg-coral-50/25'
            )}
          >
            {selectedMedia ? (
              <div className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-coral-200 bg-coral-50 text-coral-600">
                      <SelectedMediaIcon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {selectedMedia.name}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                        <Badge variant="coral">
                          {selectedMedia.format} ·{' '}
                          {selectedMedia.kind === 'video' ? 'Video' : 'Audio'}
                        </Badge>
                        <span className="tabular-nums">
                          {formatFileSize(selectedMedia.sizeBytes)}
                        </span>
                        <span aria-hidden="true" className="text-ink-muted">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-ink-muted" />
                          {selectedMedia.metadataStatus === 'loading'
                            ? 'Reading duration...'
                            : selectedMedia.durationSeconds !== null
                              ? formatMediaDuration(selectedMedia.durationSeconds)
                              : 'Duration unavailable'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!submitting && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleOpenFilePicker}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Replace</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleRemoveFile}
                        className="text-ink-muted hover:bg-coral-50 hover:text-coral-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </Button>
                    </div>
                  )}
                </div>

                {/* Genuine upload progress bar when actively uploading */}
                {submitting && uploadStage ? (
                  <div className="space-y-2 rounded-xl border border-border bg-surface-warm p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">{stageLabel}</span>
                      {uploadProgress ? (
                        <span className="font-semibold text-coral-600 tabular-nums">
                          {uploadProgress.percent}%
                        </span>
                      ) : (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-coral-600" />
                      )}
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-canvas-muted">
                      <div
                        className="h-full rounded-full coral-gradient transition-all duration-150"
                        style={{
                          width: `${uploadProgress ? uploadProgress.percent : 0}%`,
                        }}
                      />
                    </div>
                    {uploadProgress && (
                      <div className="flex items-center justify-between text-[11px] text-ink-muted tabular-nums">
                        <span>
                          {formatFileSize(uploadProgress.loadedBytes)} of{' '}
                          {formatFileSize(uploadProgress.totalBytes)}
                        </span>
                        {uploadStage === 'uploading_media' && (
                          <button
                            type="button"
                            onClick={handleCancelUpload}
                            className="font-medium text-coral-600 hover:underline"
                          >
                            Cancel upload
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-warm px-3 py-2 text-[11px] text-ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-coral-600" />
                      <span>
                        Ready to upload privately to <code className="font-mono">meeting-media</code> on submit.
                      </span>
                    </span>
                    <span className="text-ink-muted">Drop another file to replace</span>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleOpenFilePicker}
                disabled={submitting}
                className="flex w-full cursor-pointer flex-col items-center justify-center focus-visible:outline-none"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-coral-200 bg-coral-50 text-coral-600">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-medium text-ink">
                  Drag and drop an audio or video file, or{' '}
                  <span className="text-coral-600 underline decoration-coral-300 underline-offset-4">
                    browse
                  </span>
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                  {SUPPORTED_FORMAT_LABELS.map((fmt) => (
                    <Badge key={fmt} variant="slate">
                      {fmt}
                    </Badge>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-muted">
                  Maximum file size: {MAX_MEDIA_FILE_SIZE_MB} MB · Private storage upload
                </p>
              </button>
            )}
          </div>

          {fileError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-coral-300 bg-coral-50 px-3.5 py-2.5 text-xs font-medium text-coral-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                Meeting Title
              </label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Weekly Design Critique & Handoff"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                Duration (min)
              </label>
              <Input
                type="number"
                min={0}
                max={600}
                value={durationMinutes}
                onChange={(e) => {
                  setDurationTouched(true);
                  setDurationMinutes(e.target.value);
                }}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                Category
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    disabled={submitting}
                    onClick={() => setCategory(item)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      category === item
                        ? 'border-coral-300 bg-coral-50 text-coral-700'
                        : 'border-border bg-surface-elevated text-ink-secondary hover:border-border-strong hover:text-ink'
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                Participants (comma separated)
              </label>
              <Input
                value={participantsRaw}
                onChange={(e) => setParticipantsRaw(e.target.value)}
                placeholder="Elena Vance, Marcus Chen"
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
              Context Notes (optional)
            </label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add agenda context or focus areas..."
              className="min-h-[76px]"
              disabled={submitting}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface-warm px-3.5 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#1F6B47]" />
              <span>
                Files upload to your private <code className="font-mono">meeting-media</code>{' '}
                folder with user-scoped RLS.
              </span>
            </span>
            <Badge variant="sage" className="shrink-0">
              Private Bucket
            </Badge>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{selectedMedia ? 'Uploading...' : 'Saving...'}</span>
                </>
              ) : (
                <span>
                  {selectedMedia ? 'Upload & Save Meeting' : 'Save Meeting Details'}
                </span>
              )}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

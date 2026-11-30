import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileText,
  Loader2,
  MessageSquare,
  Mic2,
  Pencil,
  Printer,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  AskAiPanel,
  type QAExchangeItem,
} from '@/components/workspace/AskAiPanel';
import { AudioPlayerPlaceholder } from '@/components/workspace/AudioPlayerPlaceholder';
import { SummaryPlaceholder } from '@/components/workspace/SummaryPlaceholder';
import { TranscriptPlaceholder } from '@/components/workspace/TranscriptPlaceholder';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { downloadMeetingMarkdown } from '@/lib/exportMeeting';
import type { BrowserWhisperProgress } from '@/lib/browserWhisper';
import { cn, formatInitials } from '@/lib/utils';
import {
  askMeetingQuestion,
  type QAConversationTurn,
} from '@/services/qaService';
import type { UpdateMeetingInput } from '@/services/meetingsService';
import type { TranscriptionRuntimeMode } from '@/services/transcriptionService';
import type {
  AppRoute,
  Meeting,
  MeetingCategory,
  MeetingStatus,
} from '@/types/meeting';

interface WorkspacePageProps {
  meeting: Meeting | null;
  allMeetings: Meeting[];
  loading: boolean;
  hydratingTranscript?: boolean;
  notFoundMessage?: string | null;
  transcribingMeetingId?: string | null;
  transcriptionMode?: TranscriptionRuntimeMode;
  transcriptionProgress?: BrowserWhisperProgress & { saving?: boolean };
  summarizingMeetingId?: string | null;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
  onUpdateMeeting: (meetingId: string, updates: UpdateMeetingInput) => Promise<void>;
  onDeleteMeeting: (meetingId: string) => Promise<void>;
  onToggleActionItem: (
    meetingId: string,
    actionId: string,
    nextCompleted: boolean
  ) => Promise<void>;
  onAddActionItem: (
    meetingId: string,
    input: { task: string; owner: string; dueDate: string }
  ) => Promise<void>;
  onDeleteActionItem: (meetingId: string, actionId: string) => Promise<void>;
  onStartTranscription: (
    meetingId: string,
    options: { model: string }
  ) => Promise<void>;
  onCancelTranscription?: (meetingId: string) => void;
  onRefreshTranscription: (meetingId: string) => Promise<void>;
  onGenerateSummary: (meetingId: string) => Promise<void>;
  onRefreshSummary: (meetingId: string) => Promise<void>;
}

const CATEGORIES: MeetingCategory[] = ['Product', 'Design', 'Engineering', 'Customer'];
const STATUSES: MeetingStatus[] = ['Draft', 'Action Ready', 'Summarized'];

export function WorkspacePage({
  meeting,
  allMeetings,
  loading,
  hydratingTranscript = false,
  notFoundMessage,
  transcribingMeetingId,
  transcriptionMode = 'browser',
  transcriptionProgress,
  summarizingMeetingId,
  onNavigate,
  onOpenUpload,
  onUpdateMeeting,
  onDeleteMeeting,
  onToggleActionItem,
  onAddActionItem,
  onDeleteActionItem,
  onStartTranscription,
  onCancelTranscription,
  onRefreshTranscription,
  onGenerateSummary,
  onRefreshSummary,
}: WorkspacePageProps) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'summary' | 'transcript' | 'ask-ai'>('summary');
  const [highlightedTimestamp, setHighlightedTimestamp] = useState<string | null>(null);
  const [qaExchangesByMeeting, setQaExchangesByMeeting] = useState<
    Record<string, QAExchangeItem[]>
  >({});

  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<MeetingCategory>('Product');
  const [editStatus, setEditStatus] = useState<MeetingStatus>('Draft');
  const [editDuration, setEditDuration] = useState('0');
  const [editNotes, setEditNotes] = useState('');

  useEffect(() => {
    if (!meeting) return;
    setEditTitle(meeting.title);
    setEditCategory(meeting.category);
    setEditStatus(meeting.status);
    setEditDuration(String(meeting.durationMinutes));
    setEditNotes(meeting.notes ?? '');
  }, [meeting]);

  useEffect(() => {
    setHighlightedTimestamp(null);
    setExportOpen(false);
  }, [meeting?.id]);

  useEffect(() => {
    if (!exportOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportOpen(false);
      }
    };
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (!meeting) return;
    if (meeting.summaryStatus === 'processing' && summarizingMeetingId !== meeting.id) {
      void onRefreshSummary(meeting.id).catch(() => {});
    }
  }, [meeting, onRefreshSummary, summarizingMeetingId]);

  if (loading) {
    return (
      <div className="space-y-6" aria-label="Loading meeting workspace">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="h-8 w-36 animate-pulse rounded-xl bg-canvas-muted" />
          <div className="h-8 w-56 animate-pulse rounded-xl bg-canvas-muted" />
        </div>

        <div className="grid gap-6 lg:grid-cols-12 print:hidden">
          <div className="space-y-5 lg:col-span-8">
            <Card tone="elevated" className="animate-pulse p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-3 flex-1">
                  <div className="flex gap-2">
                    <div className="h-5 w-20 rounded-full bg-canvas-muted" />
                    <div className="h-5 w-16 rounded-full bg-canvas-muted" />
                  </div>
                  <div className="h-7 w-2/3 rounded-lg bg-canvas-muted" />
                  <div className="h-4 w-48 rounded-md bg-canvas-muted/80" />
                </div>
                <div className="flex gap-2">
                  <div className="h-8 w-16 rounded-xl bg-canvas-muted" />
                  <div className="h-8 w-24 rounded-xl bg-canvas-muted" />
                </div>
              </div>
              <div className="h-24 w-full rounded-2xl bg-canvas-muted/75" />
            </Card>

            <div className="flex gap-2">
              <div className="h-9 w-28 animate-pulse rounded-xl bg-canvas-muted" />
              <div className="h-9 w-32 animate-pulse rounded-xl bg-canvas-muted" />
              <div className="h-9 w-24 animate-pulse rounded-xl bg-canvas-muted" />
            </div>

            <Card tone="elevated" className="animate-pulse p-6 space-y-3">
              <div className="h-4 w-36 rounded-md bg-canvas-muted" />
              <div className="h-4 w-full rounded-md bg-canvas-muted/80" />
              <div className="h-4 w-5/6 rounded-md bg-canvas-muted/80" />
              <div className="h-4 w-3/4 rounded-md bg-canvas-muted/70" />
            </Card>
          </div>

          <aside className="space-y-5 lg:col-span-4">
            <Card className="animate-pulse p-5 space-y-3">
              <div className="h-4 w-32 rounded-md bg-canvas-muted" />
              <div className="h-10 w-full rounded-xl bg-canvas-muted/80" />
              <div className="h-10 w-full rounded-xl bg-canvas-muted/80" />
            </Card>
            <Card className="animate-pulse p-5 space-y-3">
              <div className="h-4 w-28 rounded-md bg-canvas-muted" />
              <div className="h-16 w-full rounded-xl bg-canvas-muted/80" />
            </Card>
          </aside>
        </div>
      </div>
    );
  }

  if (!meeting) {
    return (
      <Card className="p-10 text-center">
        <h2 className="text-lg font-semibold text-ink">
          {notFoundMessage ? 'Meeting unavailable' : 'No meeting selected'}
        </h2>
        <p className="mt-1.5 text-xs text-ink-muted">
          {notFoundMessage ??
            'Create your first meeting workspace or return to the overview dashboard.'}
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <Button
            variant="secondary"
            size="md"
            onClick={() => onNavigate({ name: 'dashboard' })}
          >
            Back to Overview
          </Button>
          <Button size="md" onClick={onOpenUpload}>
            <Upload className="h-4 w-4" />
            <span>Create Meeting</span>
          </Button>
        </div>
      </Card>
    );
  }

  const handleCopySummary = async () => {
    const text = [
      `# ${meeting.title}`,
      ...(meeting.summaryPreview ? ['', meeting.summaryPreview] : []),
      '',
      '## Key Discussion Points',
      ...meeting.executiveSummary.map((line) => `- ${line}`),
      '',
      '## Key Decisions',
      ...meeting.keyDecisions.map((line) => `- ${line}`),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Copied brief to clipboard', meeting.title, {
        id: `copy-brief-${meeting.id}`,
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      toast.error(
        'Could not copy brief',
        'Clipboard access was blocked by your browser.',
        { id: 'copy-brief-error' }
      );
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    setMutationError(null);
    setSavingEdit(true);
    try {
      const parsedDuration = Number.parseInt(editDuration, 10);
      await onUpdateMeeting(meeting.id, {
        title: editTitle.trim() || meeting.title,
        category: editCategory,
        status: editStatus,
        durationMinutes: Number.isNaN(parsedDuration)
          ? meeting.durationMinutes
          : Math.max(0, parsedDuration),
        notes: editNotes,
      });
      setEditOpen(false);
    } catch (err) {
      setMutationError(
        err instanceof Error ? err.message : 'Unable to update meeting.'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    setMutationError(null);
    setDeleting(true);
    try {
      await onDeleteMeeting(meeting.id);
      setDeleteOpen(false);
    } catch (err) {
      setMutationError(
        err instanceof Error ? err.message : 'Unable to delete meeting.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExportMarkdown = (includeTranscript: boolean) => {
    setExportOpen(false);
    try {
      const fileName = downloadMeetingMarkdown(meeting, { includeTranscript });
      toast.success(
        includeTranscript ? 'Full Markdown exported' : 'Markdown brief exported',
        fileName,
        { id: `export-md-${meeting.id}-${includeTranscript ? 'full' : 'brief'}` }
      );
    } catch (err) {
      toast.error(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to export Markdown file.',
        { id: `export-md-error-${meeting.id}` }
      );
    }
  };

  const handlePrintPdf = () => {
    setExportOpen(false);
    window.print();
  };

  const hasSavedTranscript =
    Boolean(meeting.transcriptText?.trim()) ||
    meeting.transcript.length > 0 ||
    meeting.transcriptionStatus === 'completed';

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + Meeting Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onNavigate({ name: 'dashboard' })}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Overview</span>
        </Button>

        <div className="flex items-center gap-2">
          <label htmlFor="meeting-switcher" className="text-xs text-ink-muted">
            Switch meeting:
          </label>
          <select
            id="meeting-switcher"
            value={meeting.id}
            onChange={(e) =>
              onNavigate({ name: 'workspace', meetingId: e.target.value })
            }
            className="h-8 max-w-[260px] rounded-xl border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-ink focus:border-coral-400 focus:outline-none"
          >
            {allMeetings.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {mutationError && (
        <div
          role="alert"
          className="rounded-2xl border border-coral-300 bg-coral-50 px-4 py-3 text-xs font-medium text-coral-700"
        >
          {mutationError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12 print:hidden">
        {/* Main Content Pane */}
        <div className="space-y-5 lg:col-span-8">
          <Card tone="elevated" className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="coral">{meeting.status}</Badge>
                  <Badge variant="slate">{meeting.category}</Badge>
                </div>
                <h2 className="mt-3 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  {meeting.title}
                </h2>
                <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-ink-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {meeting.dateLabel} · {meeting.timeRange}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {meeting.duration}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={handleCopySummary}>
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#2A7C54]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Brief</span>
                    </>
                  )}
                </Button>

                <div ref={exportMenuRef} className="relative">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-haspopup="menu"
                    aria-expanded={exportOpen}
                    onClick={() => setExportOpen((prev) => !prev)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export</span>
                    <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                  </Button>

                  {exportOpen && (
                    <div
                      role="menu"
                      aria-label="Export meeting options"
                      className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-border-strong bg-surface-elevated p-1.5 shadow-[0_18px_45px_-15px_rgba(23,27,34,0.22)]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleExportMarkdown(false)}
                        className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-warm"
                      >
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-coral-600" />
                        <div>
                          <p className="text-xs font-semibold text-ink">
                            Download Brief (.md)
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            Summary, decisions &amp; action items
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleExportMarkdown(true)}
                        className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-warm"
                      >
                        <Mic2 className="mt-0.5 h-4 w-4 shrink-0 text-coral-600" />
                        <div>
                          <p className="text-xs font-semibold text-ink">
                            Download Brief + Transcript (.md)
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            {hasSavedTranscript
                              ? 'Includes full timestamped transcript'
                              : 'Transcript not available yet'}
                          </p>
                        </div>
                      </button>

                      <div className="my-1 border-t border-border" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={handlePrintPdf}
                        className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-warm"
                      >
                        <Printer className="mt-0.5 h-4 w-4 shrink-0 text-ink-secondary" />
                        <div>
                          <p className="text-xs font-semibold text-ink">
                            Print / Save as PDF
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            Clean printable report layout
                          </p>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete meeting"
                  onClick={() => setDeleteOpen(true)}
                  className="h-8 w-8 text-ink-muted hover:bg-coral-50 hover:text-coral-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="mt-5">
              <AudioPlayerPlaceholder
                fileName={meeting.audioFileName}
                duration={meeting.duration}
                mediaStoragePath={meeting.mediaStoragePath}
                mediaFormat={meeting.mediaFormat}
                mediaMimeType={meeting.mediaMimeType}
                mediaSizeBytes={meeting.mediaSizeBytes}
              />
            </div>
          </Card>

          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              if (value === 'summary' || value === 'transcript' || value === 'ask-ai') {
                setActiveTab(value);
              }
            }}
          >
            <TabsList>
              <TabsTrigger value="summary">
                <Sparkles className="h-3.5 w-3.5 text-coral-600" />
                <span>AI Summary</span>
              </TabsTrigger>
              <TabsTrigger value="transcript">
                <Mic2 className="h-3.5 w-3.5 text-coral-600" />
                <span>
                  Transcript ({hydratingTranscript && meeting.transcript.length === 0 ? '...' : meeting.transcript.length})
                </span>
              </TabsTrigger>
              <TabsTrigger value="ask-ai">
                <MessageSquare className="h-3.5 w-3.5 text-coral-600" />
                <span>
                  Ask AI
                  {(qaExchangesByMeeting[meeting.id]?.length ?? 0) > 0
                    ? ` (${qaExchangesByMeeting[meeting.id].length})`
                    : ''}
                </span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="summary">
              <SummaryPlaceholder
                key={meeting.id}
                summaryPreview={meeting.summaryPreview}
                executiveSummary={meeting.executiveSummary}
                keyDecisions={meeting.keyDecisions}
                actionItems={meeting.actionItems}
                summaryStatus={meeting.summaryStatus}
                summaryError={meeting.summaryError}
                summaryModel={meeting.summaryModel}
                hasTranscript={
                  Boolean(meeting.transcriptText?.trim()) ||
                  meeting.transcript.length > 0 ||
                  meeting.transcriptionStatus === 'completed'
                }
                isSummarizing={summarizingMeetingId === meeting.id}
                onGenerateSummary={() => onGenerateSummary(meeting.id)}
                onRefreshSummary={() => onRefreshSummary(meeting.id)}
                onToggleActionItem={(actionId, nextCompleted) =>
                  onToggleActionItem(meeting.id, actionId, nextCompleted)
                }
                onAddActionItem={(input) => onAddActionItem(meeting.id, input)}
                onDeleteActionItem={(actionId) =>
                  onDeleteActionItem(meeting.id, actionId)
                }
              />
            </TabsContent>

            <TabsContent value="transcript">
              <TranscriptPlaceholder
                key={meeting.id}
                lines={meeting.transcript}
                transcriptText={meeting.transcriptText}
                transcriptionStatus={meeting.transcriptionStatus}
                transcriptionError={meeting.transcriptionError}
                transcriptionModel={meeting.transcriptionModel}
                transcriptionLanguage={meeting.transcriptionLanguage}
                transcriptionMode={transcriptionMode}
                transcriptionProgress={transcriptionProgress}
                hasUploadedMedia={Boolean(meeting.mediaStoragePath)}
                isTranscribing={transcribingMeetingId === meeting.id}
                hasActiveOtherTranscription={
                  Boolean(transcribingMeetingId) && transcribingMeetingId !== meeting.id
                }
                hydratingTranscript={hydratingTranscript}
                highlightedTimestamp={highlightedTimestamp}
                onStartTranscription={(options) =>
                  onStartTranscription(meeting.id, options)
                }
                onCancelTranscription={
                  onCancelTranscription
                    ? () => onCancelTranscription(meeting.id)
                    : undefined
                }
                onRefreshStatus={() => onRefreshTranscription(meeting.id)}
              />
            </TabsContent>

            <TabsContent value="ask-ai">
              <AskAiPanel
                key={meeting.id}
                meetingTitle={meeting.title}
                hasTranscript={
                  Boolean(meeting.transcriptText?.trim()) ||
                  meeting.transcript.length > 0 ||
                  meeting.transcriptionStatus === 'completed'
                }
                transcriptLines={meeting.transcript}
                exchanges={qaExchangesByMeeting[meeting.id] ?? []}
                onAskQuestion={async (question, history: QAConversationTurn[]) => {
                  try {
                    const res = await askMeetingQuestion(meeting.id, {
                      question,
                      history,
                    });
                    const nextItem: QAExchangeItem = {
                      id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                      question: res.question,
                      answer: res.answer,
                      answerFound: res.answer_found,
                      referencedTimestamps: res.referenced_timestamps,
                      model: res.model,
                      contextTruncated: res.context_truncated,
                      contextLimitationNote: res.context_limitation_note,
                    };
                    setQaExchangesByMeeting((prev) => ({
                      ...prev,
                      [meeting.id]: [...(prev[meeting.id] ?? []), nextItem],
                    }));
                  } catch (err) {
                    const message =
                      err instanceof Error
                        ? err.message
                        : 'Unable to answer your question right now.';
                    toast.error('Ask AI failed', message, {
                      id: `ask-ai-error-${meeting.id}`,
                    });
                    throw err;
                  }
                }}
                onClearSession={() => {
                  setQaExchangesByMeeting((prev) => ({
                    ...prev,
                    [meeting.id]: [],
                  }));
                }}
                onSelectTimestamp={(timestamp) => {
                  setHighlightedTimestamp(timestamp);
                  setActiveTab('transcript');
                }}
                onGoToTranscript={() => setActiveTab('transcript')}
              />
            </TabsContent>
          </Tabs>
        </div>

        {/* Right Metadata, Notes & Pipeline Status Rail */}
        <aside className="space-y-5 lg:col-span-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
              <Users className="h-3.5 w-3.5 text-coral-600" />
              <span>Participants ({meeting.participants.length})</span>
            </div>

            <div className="mt-4 space-y-3">
              {meeting.participants.length === 0 ? (
                <p className="text-xs text-ink-muted">No participants listed.</p>
              ) : (
                meeting.participants.map((person) => (
                  <div key={person.id} className="flex items-center gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface-elevated text-xs font-semibold text-ink">
                      {formatInitials(person.name)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {person.name}
                      </p>
                      <p className="truncate text-xs text-ink-muted">{person.role}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                <StickyNote className="h-3.5 w-3.5 text-coral-600" />
                <span>Meeting Notes</span>
              </div>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="text-xs font-medium text-coral-600 hover:underline"
              >
                {meeting.notes?.trim() ? 'Edit' : 'Add notes'}
              </button>
            </div>
            {meeting.notes?.trim() ? (
              <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-ink-secondary">
                {meeting.notes}
              </p>
            ) : (
              <p className="mt-3 text-xs text-ink-muted">
                No context notes added yet. Editing notes preserves any completed AI summary.
              </p>
            )}
          </Card>

          <Card tone="muted" className="relative overflow-hidden p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.22)_0%,transparent_72%)] blur-xl"
            />
            <div className="relative space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-coral-600">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Workspace Pipeline</span>
                </div>
                <Badge variant="sage">RLS Protected</Badge>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
                  <span className="text-ink-secondary">Media Storage</span>
                  <span className="font-medium text-ink">
                    {meeting.mediaStoragePath
                      ? meeting.mediaFormat || 'Uploaded'
                      : 'Not attached'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
                  <span className="text-ink-secondary">Whisper Transcript</span>
                  <span className="font-medium capitalize text-ink">
                    {meeting.transcriptionStatus || 'pending'}
                    {meeting.transcriptionModel ? ` · ${meeting.transcriptionModel}` : ''}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
                  <span className="text-ink-secondary">Gemini AI Summary</span>
                  <span className="font-medium capitalize text-ink">
                    {meeting.summaryStatus || 'pending'}
                    {meeting.summaryModel ? ` · ${meeting.summaryModel}` : ''}
                  </span>
                </div>
              </div>
            </div>
          </Card>
        </aside>
      </div>

      {/* Print-Only Complete Meeting Report */}
      <article
        aria-label="Printable meeting report"
        className="hidden space-y-6 text-ink print:block"
      >
        <header className="border-b border-border-strong pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-semibold uppercase tracking-[0.08em] text-coral-600">
              SmartMeet AI · Meeting Report
            </span>
            <span>
              {meeting.category} · {meeting.status} · {meeting.duration}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-ink">{meeting.title}</h1>
          <p className="mt-1 text-xs text-ink-muted">
            {meeting.dateLabel} · {meeting.timeRange}
          </p>
          <p className="mt-2 text-xs text-ink-secondary">
            <span className="font-semibold text-ink">Participants:</span>{' '}
            {meeting.participants.length > 0
              ? meeting.participants
                  .map((p) => (p.role ? `${p.name} (${p.role})` : p.name))
                  .join(', ')
              : 'None listed'}
          </p>
        </header>

        {meeting.notes?.trim() && (
          <section className="space-y-1.5 print-avoid-break">
            <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Meeting Notes
            </h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">
              {meeting.notes}
            </p>
          </section>
        )}

        <section className="space-y-1.5 print-avoid-break">
          <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Executive Summary
          </h2>
          <p className="text-sm leading-relaxed text-ink">
            {meeting.summaryPreview || 'No executive summary available yet.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Key Discussion Points
          </h2>
          {meeting.executiveSummary.length > 0 ? (
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-secondary">
              {meeting.executiveSummary.map((point, idx) => (
                <li key={idx}>{point}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-muted">No discussion points recorded.</p>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Key Decisions
          </h2>
          {meeting.keyDecisions.length > 0 ? (
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink">
              {meeting.keyDecisions.map((decision, idx) => (
                <li key={idx}>{decision}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-muted">No confirmed key decisions recorded.</p>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Action Items ({meeting.actionItems.length})
          </h2>
          {meeting.actionItems.length > 0 ? (
            <div className="space-y-2">
              {meeting.actionItems.map((item) => (
                <div
                  key={item.id}
                  className="print-avoid-break rounded-xl border border-border p-3 text-sm"
                >
                  <p className="font-medium text-ink">
                    {item.completed ? '[Completed]' : '[Open]'} {item.task}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Owner: {item.owner} · Due: {item.dueDate} · Source:{' '}
                    {item.source === 'ai' ? 'AI' : 'Manual'}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">No action items recorded.</p>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="print-heading text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Transcript
          </h2>
          {meeting.transcript.length > 0 ? (
            <div className="space-y-2">
              {meeting.transcript.map((line) => (
                <div key={line.id} className="print-avoid-break text-xs leading-relaxed">
                  <span className="font-semibold text-ink tabular-nums">
                    [{line.timestamp}] {line.speaker}:
                  </span>{' '}
                  <span className="text-ink-secondary">{line.text}</span>
                </div>
              ))}
            </div>
          ) : meeting.transcriptText?.trim() ? (
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink-secondary">
              {meeting.transcriptText}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">
              No transcript available for this meeting yet.
            </p>
          )}
        </section>
      </article>

      {/* Edit Meeting Modal */}
      <Modal
        open={editOpen}
        onOpenChange={setEditOpen}
        title="Edit Meeting Details"
        description="Update persisted meeting fields in PostgreSQL."
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-meeting-title"
              className="mb-1.5 block text-xs font-medium text-ink-secondary"
            >
              Meeting Title
            </label>
            <Input
              id="edit-meeting-title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              disabled={savingEdit}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span
                id="edit-meeting-category-label"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                Category
              </span>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-labelledby="edit-meeting-category-label"
              >
                {CATEGORIES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={editCategory === item}
                    disabled={savingEdit}
                    onClick={() => setEditCategory(item)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      editCategory === item
                        ? 'border-coral-300 bg-coral-50 text-coral-700'
                        : 'border-border bg-surface-elevated text-ink-secondary hover:text-ink'
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span
                id="edit-meeting-status-label"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                Status
              </span>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-labelledby="edit-meeting-status-label"
              >
                {STATUSES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={editStatus === item}
                    disabled={savingEdit}
                    onClick={() => setEditStatus(item)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      editStatus === item
                        ? 'border-coral-300 bg-coral-50 text-coral-700'
                        : 'border-border bg-surface-elevated text-ink-secondary hover:text-ink'
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-meeting-duration"
              className="mb-1.5 block text-xs font-medium text-ink-secondary"
            >
              Duration (minutes)
            </label>
            <Input
              id="edit-meeting-duration"
              type="number"
              min={0}
              max={600}
              value={editDuration}
              onChange={(e) => setEditDuration(e.target.value)}
              disabled={savingEdit}
            />
          </div>

          <div>
            <label
              htmlFor="edit-meeting-notes"
              className="mb-1.5 block text-xs font-medium text-ink-secondary"
            >
              Context Notes
            </label>
            <Textarea
              id="edit-meeting-notes"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              disabled={savingEdit}
              className="min-h-[84px]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditOpen(false)}
              disabled={savingEdit}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={savingEdit}>
              {savingEdit ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save Changes</span>
              )}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete Meeting Workspace"
        description="This permanently removes the meeting and its linked summary, transcript segments, and action items."
        details={
          <p className="rounded-2xl border border-border bg-surface-warm p-4 text-sm font-medium text-ink">
            {meeting.title}
          </p>
        }
        confirmLabel="Delete Meeting"
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

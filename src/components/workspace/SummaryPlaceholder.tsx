import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { ActionItem, SummaryStatus } from '@/types/meeting';

interface SummaryPlaceholderProps {
  summaryPreview?: string;
  executiveSummary: string[];
  keyDecisions: string[];
  actionItems: ActionItem[];
  summaryStatus?: SummaryStatus;
  summaryError?: string;
  summaryModel?: string;
  hasTranscript: boolean;
  isSummarizing: boolean;
  onGenerateSummary: () => Promise<void>;
  onRefreshSummary: () => Promise<void>;
  onToggleActionItem: (actionId: string, nextCompleted: boolean) => Promise<void> | void;
  onAddActionItem?: (input: {
    task: string;
    owner: string;
    dueDate: string;
  }) => Promise<void>;
  onDeleteActionItem?: (actionId: string) => Promise<void>;
}

function getSummaryStatusBadge(status: SummaryStatus) {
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

export function SummaryPlaceholder({
  summaryPreview,
  executiveSummary,
  keyDecisions,
  actionItems,
  summaryStatus = 'pending',
  summaryError,
  summaryModel,
  hasTranscript,
  isSummarizing,
  onGenerateSummary,
  onRefreshSummary,
  onToggleActionItem,
  onAddActionItem,
  onDeleteActionItem,
}: SummaryPlaceholderProps) {
  const [newTask, setNewTask] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [adding, setAdding] = useState(false);
  const [actionFilter, setActionFilter] = useState<'all' | 'open' | 'completed'>('all');
  const [deletingActionId, setDeletingActionId] = useState<string | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<ActionItem | null>(null);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const effectiveStatus: SummaryStatus = isSummarizing
    ? 'processing'
    : summaryStatus;
  const statusBadge = getSummaryStatusBadge(effectiveStatus);
  const activeError =
    requestError || (effectiveStatus === 'failed' ? summaryError : null);

  const handleGenerate = async () => {
    setRequestError(null);
    try {
      await onGenerateSummary();
    } catch (err) {
      setRequestError(
        err instanceof Error
          ? err.message
          : 'Unable to generate AI summary for this meeting.'
      );
    }
  };

  const handleRequestGenerateClick = () => {
    if (effectiveStatus === 'completed') {
      setConfirmRegenerateOpen(true);
      return;
    }
    void handleGenerate();
  };

  const handleConfirmDeleteActionItem = async () => {
    if (!onDeleteActionItem || !pendingDeleteItem) return;
    setActionError(null);
    setDeletingActionId(pendingDeleteItem.id);
    try {
      await onDeleteActionItem(pendingDeleteItem.id);
      setPendingDeleteItem(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to delete action item.'
      );
      setPendingDeleteItem(null);
    } finally {
      setDeletingActionId(null);
    }
  };

  const handleRefresh = async () => {
    setRequestError(null);
    setRefreshing(true);
    try {
      await onRefreshSummary();
    } catch (err) {
      setRequestError(
        err instanceof Error ? err.message : 'Unable to refresh summary status.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!onAddActionItem || !newTask.trim()) return;
    setActionError(null);
    setAdding(true);
    try {
      await onAddActionItem({
        task: newTask.trim(),
        owner: newOwner.trim() || 'Unassigned',
        dueDate: newDueDate.trim() || 'TBD',
      });
      setNewTask('');
      setNewOwner('');
      setNewDueDate('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to save action item.'
      );
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Gemini AI Summary Control Header */}
      <Card tone="muted" className="p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-coral-600" />
              <span className="text-sm font-semibold text-ink">
                Gemini AI Summary
              </span>
              <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
              {summaryModel && (
                <Badge variant="slate">{summaryModel}</Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">
              {!hasTranscript
                ? 'Transcribe the meeting recording in the Transcript tab first to unlock AI summary generation.'
                : effectiveStatus === 'processing'
                  ? 'Analyzing transcript with Gemini to extract summary, discussion points, decisions, and action items...'
                  : effectiveStatus === 'completed'
                    ? 'Saved in Supabase. Regenerating updates the summary and replaces only AI-extracted action items.'
                    : 'Generate a structured executive summary, key discussion points, decisions, and action items.'}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing || effectiveStatus === 'processing'}
              title="Sync summary status from backend"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handleRequestGenerateClick}
              disabled={!hasTranscript || effectiveStatus === 'processing'}
            >
              {effectiveStatus === 'processing' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Summarizing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {effectiveStatus === 'completed' || effectiveStatus === 'failed'
                      ? 'Regenerate Summary'
                      : 'Generate AI Summary'}
                  </span>
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>

      {activeError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-coral-300 bg-coral-50 px-4 py-3 text-xs font-medium text-coral-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}

      {effectiveStatus === 'processing' ? (
        <Card tone="elevated" className="p-10 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-coral-600" />
          <p className="mt-3 text-sm font-medium text-ink">
            Generating structured meeting brief with Gemini...
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Your manual action items will remain untouched.
          </p>
        </Card>
      ) : effectiveStatus === 'completed' ? (
        <>
          <Card tone="elevated" className="p-6">
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Executive Summary
            </h3>
            <p className="mt-3.5 text-sm leading-relaxed text-ink">
              {summaryPreview ||
                executiveSummary[0] ||
                'No executive summary text returned.'}
            </p>
          </Card>

          <Card tone="elevated" className="p-6">
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Key Discussion Points
            </h3>
            {executiveSummary.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No discussion points recorded.
              </p>
            ) : (
              <ul className="mt-3.5 space-y-2.5">
                {executiveSummary.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-ink-secondary"
                  >
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-coral-400" />
                    <span className="leading-relaxed">{point}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card tone="elevated" className="p-6">
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Key Decisions
            </h3>
            {keyDecisions.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No confirmed decisions were explicitly stated in the transcript.
              </p>
            ) : (
              <ul className="mt-3.5 space-y-2.5">
                {keyDecisions.map((decision, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-ink"
                  >
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-coral-500" />
                    <span className="leading-relaxed">{decision}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : (
        <Card tone="elevated" className="p-8 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-coral-200/80 bg-coral-50 text-coral-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-ink">
            {effectiveStatus === 'failed'
              ? 'Summary generation failed'
              : 'No AI summary generated yet'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            {hasTranscript
              ? 'Click "Generate AI Summary" above to extract an executive brief, key discussion points, decisions, and action items from your transcript.'
              : 'Once a transcript is ready in the Transcript tab, you can generate an AI summary here.'}
          </p>
        </Card>
      )}

      {/* Action Items (preserves manual items + distinguishes AI items with source badges) */}
      <Card tone="elevated" className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Action Items
            </h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Manual items are preserved across AI summary regenerations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Filter action items"
            >
              {(
                [
                  { id: 'all', label: `All (${actionItems.length})` },
                  {
                    id: 'open',
                    label: `Open (${actionItems.filter((item) => !item.completed).length})`,
                  },
                  {
                    id: 'completed',
                    label: `Completed (${actionItems.filter((item) => item.completed).length})`,
                  },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={actionFilter === option.id}
                  onClick={() => setActionFilter(option.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors tabular-nums',
                    actionFilter === option.id
                      ? 'border-coral-300 bg-coral-50 text-coral-700'
                      : 'border-border bg-surface text-ink-secondary hover:text-ink'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-ink-muted tabular-nums">
              {actionItems.filter((item) => item.completed).length} of {actionItems.length} completed
            </span>
          </div>
        </div>

        <div className="mt-3.5 space-y-2.5">
          {(() => {
            const visibleItems = actionItems.filter((item) => {
              if (actionFilter === 'open') return !item.completed;
              if (actionFilter === 'completed') return item.completed;
              return true;
            });

            if (actionItems.length === 0) {
              return (
                <p className="rounded-xl border border-dashed border-border-strong px-4 py-5 text-center text-xs text-ink-muted">
                  No action items yet. Add one manually below or generate from your transcript.
                </p>
              );
            }

            if (visibleItems.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-border-strong px-4 py-5 text-center">
                  <p className="text-xs text-ink-muted">
                    {actionFilter === 'open'
                      ? 'No open action items remaining.'
                      : 'No completed action items yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActionFilter('all')}
                    className="mt-2 text-xs font-medium text-coral-600 hover:underline"
                  >
                    Show all action items
                  </button>
                </div>
              );
            }

            return visibleItems.map((item) => {
              const isAi = item.source === 'ai';
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex flex-col gap-2.5 rounded-xl border px-4 py-3 transition-all sm:flex-row sm:items-center sm:justify-between',
                    item.completed
                      ? 'border-border bg-surface-warm/70 text-ink-muted'
                      : 'border-border bg-surface hover:border-border-strong'
                  )}
                >
                  <button
                    type="button"
                    aria-label={
                      item.completed
                        ? `Mark "${item.task}" as open`
                        : `Mark "${item.task}" as completed`
                    }
                    onClick={() => onToggleActionItem(item.id, !item.completed)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    {item.completed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2A7C54]" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-coral-500" />
                    )}
                    <span
                      className={cn(
                        'text-sm leading-snug',
                        item.completed ? 'line-through text-ink-muted' : 'font-medium text-ink'
                      )}
                    >
                      {item.task}
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 sm:pl-0">
                    <Badge variant={isAi ? 'coral' : 'default'}>
                      {isAi ? 'AI' : 'Manual'}
                    </Badge>
                    <Badge variant={item.completed ? 'sage' : 'slate'}>
                      {item.owner} · {item.dueDate}
                    </Badge>
                    {onDeleteActionItem && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteItem(item)}
                        disabled={deletingActionId === item.id}
                        aria-label={`Delete action item: ${item.task}`}
                        className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-coral-50 hover:text-coral-600 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            });
          })()}
        </div>

        {actionError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-coral-300 bg-coral-50 px-3.5 py-2 text-xs font-medium text-coral-700"
          >
            {actionError}
          </div>
        )}

        {onAddActionItem && (
          <form onSubmit={handleAdd} className="mt-4 grid gap-2.5 border-t border-border pt-4 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <Input
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                aria-label="New action item task"
                placeholder="Add manual action item..."
                disabled={adding}
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                value={newOwner}
                onChange={(e) => setNewOwner(e.target.value)}
                aria-label="Action item owner"
                placeholder="Owner"
                disabled={adding}
              />
            </div>
            <div className="flex gap-2 sm:col-span-3">
              <Input
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                aria-label="Action item due date"
                placeholder="Due (e.g. Dec 5)"
                disabled={adding}
              />
              <Button
                type="submit"
                size="icon"
                disabled={adding || !newTask.trim()}
                aria-label="Add action item"
                className="h-10 w-10 shrink-0"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </form>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        onOpenChange={(open) => {
          if (!open && !deletingActionId) {
            setPendingDeleteItem(null);
          }
        }}
        title="Delete Action Item"
        description="Are you sure you want to permanently remove this action item?"
        details={
          pendingDeleteItem && (
            <div className="space-y-2 rounded-2xl border border-border bg-surface-warm p-4">
              <p className="text-sm font-medium text-ink">
                {pendingDeleteItem.task}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={pendingDeleteItem.source === 'ai' ? 'coral' : 'default'}>
                  {pendingDeleteItem.source === 'ai' ? 'AI' : 'Manual'}
                </Badge>
                <Badge variant="slate">
                  {pendingDeleteItem.owner} · {pendingDeleteItem.dueDate}
                </Badge>
              </div>
            </div>
          )
        }
        confirmLabel="Delete Item"
        loading={Boolean(deletingActionId)}
        onConfirm={handleConfirmDeleteActionItem}
      />

      <ConfirmDialog
        open={confirmRegenerateOpen}
        onOpenChange={setConfirmRegenerateOpen}
        title="Regenerate AI Summary?"
        description="This will replace the existing AI-generated executive summary, discussion points, key decisions, and AI-generated action items."
        details={
          <div className="rounded-2xl border border-border bg-surface-warm p-4 text-xs leading-relaxed text-ink-secondary">
            All <span className="font-semibold text-ink">manual action items</span> in this meeting workspace will remain untouched.
          </div>
        }
        confirmLabel="Regenerate Summary"
        onConfirm={() => {
          setConfirmRegenerateOpen(false);
          void handleGenerate();
        }}
      />
    </div>
  );
}

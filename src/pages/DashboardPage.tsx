import { useDeferredValue, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  FolderOpen,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { MeetingCard } from '@/components/meetings/MeetingCard';
import { StatsGrid } from '@/components/meetings/StatsGrid';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MAX_MEDIA_FILE_SIZE_MB, SUPPORTED_FORMAT_LABELS } from '@/lib/mediaUpload';
import { cn } from '@/lib/utils';
import type {
  AppRoute,
  DashboardStat,
  Meeting,
  MeetingCategory,
  MeetingStatus,
} from '@/types/meeting';

interface DashboardPageProps {
  mode: 'overview' | 'meetings';
  meetings: Meeting[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
  onDropMediaFile?: (file: File) => void;
}

type StatusFilter = 'All' | MeetingStatus;
type CategoryFilter = 'All' | MeetingCategory;
type SortOption =
  | 'newest'
  | 'oldest'
  | 'longest'
  | 'most-open-actions'
  | 'title-asc';

const STATUS_FILTERS: StatusFilter[] = ['All', 'Action Ready', 'Summarized', 'Draft'];
const CATEGORY_FILTERS: CategoryFilter[] = [
  'All',
  'Product',
  'Design',
  'Engineering',
  'Customer',
];
const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'longest', label: 'Longest duration' },
  { value: 'most-open-actions', label: 'Most open action items' },
  { value: 'title-asc', label: 'Title A–Z' },
];

function getTimestamp(meeting: Meeting): number {
  if (!meeting.createdAt) return 0;
  const parsed = new Date(meeting.createdAt).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getOpenActionCount(meeting: Meeting): number {
  return meeting.actionItems.filter((item) => !item.completed).length;
}

export function DashboardPage({
  mode,
  meetings,
  loading,
  error,
  onRetry,
  searchQuery,
  onSearchChange,
  onNavigate,
  onOpenUpload,
  onDropMediaFile,
}: DashboardPageProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [isBannerDragging, setIsBannerDragging] = useState(false);

  const deferredSearch = useDeferredValue(searchQuery);

  const filteredMeetings = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();

    const matches = meetings.filter((meeting) => {
      if (statusFilter !== 'All' && meeting.status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== 'All' && meeting.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;

      return (
        meeting.title.toLowerCase().includes(q) ||
        meeting.category.toLowerCase().includes(q) ||
        meeting.summaryPreview.toLowerCase().includes(q) ||
        (meeting.notes ?? '').toLowerCase().includes(q) ||
        meeting.participants.some((p) => p.name.toLowerCase().includes(q)) ||
        meeting.actionItems.some((item) => item.task.toLowerCase().includes(q))
      );
    });

    const sorted = [...matches];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return getTimestamp(a) - getTimestamp(b);
        case 'longest':
          return (
            b.durationMinutes - a.durationMinutes ||
            getTimestamp(b) - getTimestamp(a)
          );
        case 'most-open-actions':
          return (
            getOpenActionCount(b) - getOpenActionCount(a) ||
            b.actionItems.length - a.actionItems.length ||
            getTimestamp(b) - getTimestamp(a)
          );
        case 'title-asc':
          return a.title.localeCompare(b.title);
        case 'newest':
        default:
          return getTimestamp(b) - getTimestamp(a);
      }
    });

    return sorted;
  }, [categoryFilter, deferredSearch, meetings, sortBy, statusFilter]);

  const dynamicStats: DashboardStat[] = useMemo(() => {
    const totalMinutes = meetings.reduce((sum, m) => sum + m.durationMinutes, 0);
    const totalHours = (totalMinutes / 60).toFixed(1);
    const openActions = meetings.reduce(
      (sum, m) => sum + m.actionItems.filter((a) => !a.completed).length,
      0
    );
    const totalActions = meetings.reduce((sum, m) => sum + m.actionItems.length, 0);
    const readyCount = meetings.filter(
      (m) => m.status === 'Action Ready' || m.status === 'Summarized'
    ).length;

    return [
      {
        id: 'meetings-captured',
        label: 'Meetings Captured',
        value: String(meetings.length),
        delta: meetings.length === 1 ? '1 saved' : `${meetings.length} saved`,
        helper: 'Persisted in Supabase PostgreSQL',
      },
      {
        id: 'hours-transcribed',
        label: 'Hours Logged',
        value: `${totalHours}h`,
        delta:
          meetings.length > 0
            ? `${Math.round(totalMinutes / meetings.length)}m avg`
            : '0m avg',
        helper: 'Total scheduled & recorded time',
      },
      {
        id: 'action-items',
        label: 'Action Items Tracked',
        value: String(totalActions),
        delta: `${openActions} open`,
        helper: 'Assigned with target dates',
      },
      {
        id: 'ready-workspaces',
        label: 'Workspaces Ready',
        value: String(readyCount),
        delta: `${meetings.length - readyCount} drafts`,
        helper: 'RLS protected to your account',
      },
    ];
  }, [meetings]);

  const hasActiveFilters =
    Boolean(deferredSearch.trim()) ||
    statusFilter !== 'All' ||
    categoryFilter !== 'All' ||
    sortBy !== 'newest';

  const displayedMeetings =
    mode === 'overview' && !hasActiveFilters
      ? filteredMeetings.slice(0, 4)
      : filteredMeetings;

  const latestMeetingId = meetings[0]?.id;

  return (
    <div className="space-y-8">
      {/* Overview Upload Callout Banner */}
      {mode === 'overview' && (
        <Card
          tone="elevated"
          onDragOver={(e) => {
            if (!onDropMediaFile) return;
            e.preventDefault();
            setIsBannerDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsBannerDragging(false);
            }
          }}
          onDrop={(e) => {
            if (!onDropMediaFile) return;
            e.preventDefault();
            setIsBannerDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) {
              onDropMediaFile(dropped);
            }
          }}
          className={cn(
            'relative overflow-hidden rounded-3xl border-border-strong p-6 transition-all sm:p-8',
            isBannerDragging && 'border-coral-500 ring-4 ring-coral-500/15'
          )}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-16 h-60 w-60 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.22)_0%,rgba(255,142,84,0.1)_48%,transparent_74%)] blur-2xl"
          />
          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-xl">
              <Badge variant="coral">
                <Sparkles className="h-3 w-3" />
                <span>Meeting Intelligence Hub</span>
              </Badge>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
                Keep every team conversation calm, searchable, and actionable.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                Drop or select a recording ({SUPPORTED_FORMAT_LABELS.join(', ')} · up to{' '}
                {MAX_MEDIA_FILE_SIZE_MB} MB) to store securely, transcribe with
                Whisper.cpp, generate Gemini summaries, and ask AI questions.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <Button size="lg" onClick={onOpenUpload}>
                <Upload className="h-4 w-4" />
                <span>Upload Meeting</span>
              </Button>
              {latestMeetingId && (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() =>
                    onNavigate({
                      name: 'workspace',
                      meetingId: latestMeetingId,
                    })
                  }
                >
                  <span>Open Latest Workspace</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Statistics Row */}
      {mode === 'overview' && (
        <section aria-label="Meeting statistics">
          <StatsGrid stats={dynamicStats} loading={loading} />
        </section>
      )}

      {/* Error State */}
      {error && (
        <Card className="border-coral-300 bg-coral-50/70 p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-coral-600" />
              <div>
                <p className="text-sm font-semibold text-coral-700">
                  Could not load meetings from Supabase
                </p>
                <p className="mt-0.5 text-xs text-coral-700/85">{error}</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </Button>
          </div>
        </Card>
      )}

      {/* Meetings List, Filters & Sort */}
      <section aria-label="Recent meetings" className="space-y-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                {mode === 'overview' ? 'Recent Meetings' : 'All Meetings'}
              </h2>
              {!loading && (
                <Badge variant="slate" className="tabular-nums">
                  {filteredMeetings.length === meetings.length
                    ? `${meetings.length} ${meetings.length === 1 ? 'meeting' : 'meetings'}`
                    : `${filteredMeetings.length} of ${meetings.length} matching`}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Filter by status or category, sort, and open any meeting workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="dashboard-sort"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>Sort:</span>
            </label>
            <select
              id="dashboard-sort"
              aria-label="Sort meetings"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-9 rounded-xl border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-ink focus:border-coral-400 focus:outline-none"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status & Category Filter Toolbar */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface/65 p-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by meeting status">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Status:
            </span>
            {STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-all',
                  statusFilter === status
                    ? 'border-coral-300 bg-coral-50 text-coral-700 shadow-xs'
                    : 'border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink'
                )}
              >
                {status}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by meeting category">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Category:
            </span>
            {CATEGORY_FILTERS.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={categoryFilter === category}
                onClick={() => setCategoryFilter(category)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-all',
                  categoryFilter === category
                    ? 'border-coral-300 bg-coral-50 text-coral-700 shadow-xs'
                    : 'border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink'
                )}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile inline search */}
        <div className="md:hidden">
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search meetings"
            placeholder="Search meetings, notes, tasks..."
            leadingIcon={<Search className="h-4 w-4" />}
            trailingAction={
              searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="rounded-lg p-1 text-ink-muted transition-colors hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : undefined
            }
          />
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="h-52 animate-pulse p-6">
                <div className="flex gap-2">
                  <div className="h-5 w-20 rounded-full bg-canvas-muted" />
                  <div className="h-5 w-16 rounded-full bg-canvas-muted" />
                </div>
                <div className="mt-4 h-5 w-3/4 rounded-lg bg-canvas-muted" />
                <div className="mt-3 h-4 w-full rounded-lg bg-canvas-muted/80" />
                <div className="mt-2 h-4 w-2/3 rounded-lg bg-canvas-muted/80" />
                <div className="mt-8 flex justify-between border-t border-border pt-4">
                  <div className="h-7 w-20 rounded-full bg-canvas-muted" />
                  <div className="h-4 w-28 rounded-lg bg-canvas-muted" />
                </div>
              </Card>
            ))}
          </div>
        ) : meetings.length === 0 ? (
          <Card className="p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-coral-200 bg-coral-50 text-coral-600">
              <FolderOpen className="h-5 w-5" />
            </div>
            <p className="mt-4 text-base font-semibold text-ink">
              Your meeting workspace is empty
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
              Upload your first recording or create a meeting entry to unlock
              Whisper transcripts, Gemini AI summaries, and Ask AI Q&amp;A.
            </p>
            <div className="mt-5 flex justify-center">
              <Button size="md" onClick={onOpenUpload}>
                <Upload className="h-4 w-4" />
                <span>Create First Meeting</span>
              </Button>
            </div>
          </Card>
        ) : displayedMeetings.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-medium text-ink">No matching meetings found</p>
            <p className="mt-1 text-xs text-ink-muted">
              Try clearing your filters or create a new meeting workspace.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStatusFilter('All');
                  setCategoryFilter('All');
                  setSortBy('newest');
                  onSearchChange('');
                }}
              >
                Reset Filters
              </Button>
              <Button size="sm" onClick={onOpenUpload}>
                Upload Meeting
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {displayedMeetings.map((meeting) => (
              <MeetingCard
                key={meeting.id}
                meeting={meeting}
                onOpen={(id) => onNavigate({ name: 'workspace', meetingId: id })}
              />
            ))}
          </div>
        )}

        {mode === 'overview' && !hasActiveFilters && filteredMeetings.length > 4 && (
          <div className="flex justify-end pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate({ name: 'meetings' })}
            >
              <span>View all {filteredMeetings.length} meetings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

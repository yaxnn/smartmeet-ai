import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2 } from 'lucide-react';
import { AmbientBackdrop } from '@/components/common/AmbientBackdrop';
import { BrandLogo } from '@/components/common/BrandLogo';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { useAuth } from '@/contexts/AuthContext';
import type { BrowserWhisperProgress } from '@/lib/browserWhisper';
import { useAppRouter } from '@/lib/router';
import {
  createActionItem,
  createMeeting,
  deleteActionItem,
  deleteMeeting,
  fetchMeetingById,
  fetchMeetingsForUser,
  isValidUuid,
  toggleActionItem,
  updateMeeting,
  type CreateMeetingWithMediaInput,
  type UpdateMeetingInput,
} from '@/services/meetingsService';
import { ensureOwnProfile } from '@/services/profileService';
import {
  fetchMeetingSummary,
  generateMeetingSummary,
  mapBackendActionItems,
  type BackendSummaryResponse,
} from '@/services/summaryService';
import {
  disposeBrowserWhisperWorker,
  fetchMeetingTranscription,
  isTranscriptionCancelledError,
  mapBackendSegmentsToLines,
  peekTranscriptionMode,
  resolveTranscriptionMode,
  startMeetingTranscription,
  type BackendTranscriptionResponse,
  type TranscriptionRuntimeMode,
} from '@/services/transcriptionService';
import type { AppRoute, Meeting } from '@/types/meeting';

const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const LandingPage = lazy(() =>
  import('@/pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import('@/pages/SignupPage').then((m) => ({ default: m.SignupPage }))
);
const WorkspacePage = lazy(() =>
  import('@/pages/WorkspacePage').then((m) => ({ default: m.WorkspacePage }))
);
const UploadMeetingModal = lazy(() =>
  import('@/components/meetings/UploadMeetingModal').then((m) => ({
    default: m.UploadMeetingModal,
  }))
);

function RouteLoadingCard({ label = 'Loading view...' }: { label?: string }) {
  return (
    <Card className="flex flex-col items-center justify-center p-12 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-coral-600" />
      <p className="mt-3 text-sm font-medium text-ink">{label}</p>
    </Card>
  );
}

function FullScreenRouteFallback() {
  return (
    <div className="relative flex min-h-screen items-center justify-center px-4">
      <AmbientBackdrop variant="app" />
      <Card tone="elevated" className="w-full max-w-sm p-8 text-center">
        <div className="flex justify-center">
          <BrandLogo />
        </div>
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-coral-600" />
          <span>Loading workspace...</span>
        </div>
      </Card>
    </div>
  );
}

function isProtectedRoute(route: AppRoute): boolean {
  return (
    route.name === 'dashboard' ||
    route.name === 'meetings' ||
    route.name === 'workspace'
  );
}

function isAuthRoute(route: AppRoute): boolean {
  return route.name === 'login' || route.name === 'signup';
}

export function App() {
  const { user, profile, loading: authLoading, signOut } = useAuth();
  const { route, navigate } = useAppRouter();
  const toast = useToast();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null);
  const [hydratedMeetingIds, setHydratedMeetingIds] = useState<Record<string, true>>({});
  const [hydratingMeetingId, setHydratingMeetingId] = useState<string | null>(null);
  const [meetingsError, setMeetingsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadModalMounted, setUploadModalMounted] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [transcriptionMode, setTranscriptionMode] = useState<TranscriptionRuntimeMode>(
    () => peekTranscriptionMode()
  );
  const [transcribingMeetingId, setTranscribingMeetingId] = useState<string | null>(null);
  const [transcriptionProgressByMeeting, setTranscriptionProgressByMeeting] = useState<
    Record<string, BrowserWhisperProgress & { saving?: boolean }>
  >({});
  const transcriptionAbortRef = useRef<Record<string, AbortController>>({});
  const [summarizingMeetingId, setSummarizingMeetingId] = useState<string | null>(null);
  const [pendingRoute, setPendingRoute] = useState<AppRoute | null>(null);
  const [redirectNotice, setRedirectNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void resolveTranscriptionMode().then((mode) => {
      if (active) {
        setTranscriptionMode(mode);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(transcriptionAbortRef.current).forEach((ctrl) => ctrl.abort());
      transcriptionAbortRef.current = {};
      disposeBrowserWhisperWorker();
    };
  }, []);

  // Route protection: redirect unauthenticated users away from protected routes
  // and authenticated users away from login/signup pages.
  useEffect(() => {
    if (authLoading) return;

    if (!user && isProtectedRoute(route)) {
      setPendingRoute(route);
      setRedirectNotice('Sign in to access your SmartMeet AI workspace.');
      navigate({ name: 'login' }, { replace: true });
      return;
    }

    if (user && isAuthRoute(route)) {
      const target = pendingRoute ?? { name: 'dashboard' };
      setPendingRoute(null);
      setRedirectNotice(null);
      navigate(target, { replace: true });
    }
  }, [authLoading, navigate, pendingRoute, route, user]);

  const loadMeetings = useCallback(async () => {
    if (!user) {
      setMeetings([]);
      setMeetingsError(null);
      setMeetingsLoading(false);
      setLoadedForUserId(null);
      setHydratedMeetingIds({});
      setHydratingMeetingId(null);
      return;
    }

    setMeetingsLoading(true);
    setMeetingsError(null);
    setHydratedMeetingIds({});
    try {
      const rows = await fetchMeetingsForUser(user.id);
      setMeetings(rows);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to load meetings from PostgreSQL.';
      setMeetingsError(msg);
      toast.error('Could not load meetings', msg, { id: 'load-meetings-error' });
    } finally {
      setMeetingsLoading(false);
      setLoadedForUserId(user.id);
    }
  }, [toast, user]);

  useEffect(() => {
    void loadMeetings();
  }, [loadMeetings]);

  const isFetchingMeetings =
    Boolean(user) && (meetingsLoading || loadedForUserId !== user?.id);

  const requestedUuidMissing = useMemo(() => {
    if (route.name !== 'workspace') return false;
    if (!route.meetingId || !isValidUuid(route.meetingId)) return false;
    if (isFetchingMeetings) return false;
    return !meetings.some((m) => m.id === route.meetingId);
  }, [isFetchingMeetings, meetings, route]);

  const activeMeeting = useMemo(() => {
    if (meetings.length === 0) return null;
    if (route.name === 'workspace') {
      if (route.meetingId && isValidUuid(route.meetingId)) {
        return meetings.find((m) => m.id === route.meetingId) ?? null;
      }
      return meetings[0];
    }
    return meetings[0];
  }, [meetings, route]);

  const activeWorkspaceMeetingId =
    route.name === 'workspace' ? activeMeeting?.id ?? null : null;

  // Hydrate full transcript text and segments on demand only when opening a workspace.
  useEffect(() => {
    if (!user || !activeWorkspaceMeetingId) return;
    if (hydratedMeetingIds[activeWorkspaceMeetingId]) return;

    let cancelled = false;
    setHydratingMeetingId(activeWorkspaceMeetingId);

    fetchMeetingById(activeWorkspaceMeetingId)
      .then((hydrated) => {
        if (cancelled) return;
        if (hydrated) {
          setMeetings((prev) =>
            prev.map((m) => (m.id === hydrated.id ? hydrated : m))
          );
          setHydratedMeetingIds((prev) => ({ ...prev, [hydrated.id]: true }));
        }
      })
      .catch(() => {
        // Keep lightweight meeting data visible if detail hydration fails
      })
      .finally(() => {
        if (!cancelled) {
          setHydratingMeetingId((current) =>
            current === activeWorkspaceMeetingId ? null : current
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceMeetingId, hydratedMeetingIds, user]);

  const handleOpenUpload = () => {
    if (!user) {
      setPendingRoute({ name: 'dashboard' });
      setRedirectNotice('Sign in to create and save a meeting workspace.');
      navigate({ name: 'login' });
      return;
    }
    setUploadModalMounted(true);
    setUploadOpen(true);
  };

  const handleDropMediaFile = (file: File) => {
    if (!user) {
      setPendingRoute({ name: 'dashboard' });
      setRedirectNotice('Sign in to stage an audio or video recording.');
      navigate({ name: 'login' });
      return;
    }
    setDroppedFile(file);
    setUploadModalMounted(true);
    setUploadOpen(true);
  };

  const handleCreateMeeting = async (
    input: CreateMeetingWithMediaInput
  ): Promise<Meeting> => {
    if (!user) {
      throw new Error('You must be signed in to create a meeting.');
    }
    try {
      if (!profile) {
        await ensureOwnProfile(user);
      }
      const created = await createMeeting(user.id, input);
      setMeetings((prev) => [created, ...prev]);
      setHydratedMeetingIds((prev) => ({ ...prev, [created.id]: true }));
      toast.success('Meeting created', created.title, {
        id: `create-meeting-${created.id}`,
      });
      return created;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to create meeting.';
      if (!/cancel/i.test(msg)) {
        toast.error('Failed to create meeting', msg, {
          id: 'create-meeting-error',
        });
      }
      throw err;
    }
  };

  const handleUpdateMeeting = async (
    meetingId: string,
    updates: UpdateMeetingInput
  ) => {
    try {
      const updated = await updateMeeting(meetingId, updates);
      setMeetings((prev) =>
        prev.map((m) => (m.id === meetingId ? updated : m))
      );
      setHydratedMeetingIds((prev) => ({ ...prev, [meetingId]: true }));
      toast.success('Meeting updated', updated.title, {
        id: `update-meeting-${meetingId}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update meeting.';
      toast.error('Failed to update meeting', msg, {
        id: `update-meeting-error-${meetingId}`,
      });
      throw err;
    }
  };

  const handleDeleteMeeting = async (meetingId: string) => {
    const target = meetings.find((m) => m.id === meetingId);
    try {
      await deleteMeeting(meetingId, target?.mediaStoragePath);
      setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
      toast.success('Meeting deleted', target?.title, {
        id: `delete-meeting-${meetingId}`,
      });
      navigate({ name: 'dashboard' });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to delete meeting.';
      toast.error('Failed to delete meeting', msg, {
        id: `delete-meeting-error-${meetingId}`,
      });
      throw err;
    }
  };

  const handleToggleActionItem = async (
    meetingId: string,
    actionId: string,
    nextCompleted: boolean
  ) => {
    const targetTask = meetings
      .find((m) => m.id === meetingId)
      ?.actionItems.find((item) => item.id === actionId)?.task;

    setMeetings((prev) =>
      prev.map((m) =>
        m.id === meetingId
          ? {
              ...m,
              actionItems: m.actionItems.map((item) =>
                item.id === actionId
                  ? { ...item, completed: nextCompleted }
                  : item
              ),
            }
          : m
      )
    );

    try {
      await toggleActionItem(actionId, nextCompleted);
      toast.success(
        nextCompleted ? 'Action item completed' : 'Action item reopened',
        targetTask,
        { id: `toggle-action-${actionId}` }
      );
    } catch (err) {
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                actionItems: m.actionItems.map((item) =>
                  item.id === actionId
                    ? { ...item, completed: !nextCompleted }
                    : item
                ),
              }
            : m
        )
      );
      const msg =
        err instanceof Error ? err.message : 'Unable to update action item.';
      toast.error('Could not update action item', msg, {
        id: `toggle-action-error-${actionId}`,
      });
    }
  };

  const handleAddActionItem = async (
    meetingId: string,
    input: { task: string; owner: string; dueDate: string }
  ) => {
    try {
      const created = await createActionItem({
        meetingId,
        task: input.task,
        owner: input.owner,
        dueDate: input.dueDate,
      });
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === meetingId
            ? { ...m, actionItems: [...m.actionItems, created] }
            : m
        )
      );
      toast.success('Action item added', created.task, {
        id: `add-action-${created.id}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to add action item.';
      toast.error('Failed to add action item', msg, {
        id: `add-action-error-${meetingId}`,
      });
      throw err;
    }
  };

  const handleDeleteActionItem = async (meetingId: string, actionId: string) => {
    const targetTask = meetings
      .find((m) => m.id === meetingId)
      ?.actionItems.find((item) => item.id === actionId)?.task;

    try {
      await deleteActionItem(actionId);
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                actionItems: m.actionItems.filter((item) => item.id !== actionId),
              }
            : m
        )
      );
      toast.success('Action item deleted', targetTask, {
        id: `delete-action-${actionId}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to delete action item.';
      toast.error('Failed to delete action item', msg, {
        id: `delete-action-error-${actionId}`,
      });
      throw err;
    }
  };

  const applyTranscriptionResult = useCallback(
    (meetingId: string, result: BackendTranscriptionResponse) => {
      const mappedLines = mapBackendSegmentsToLines(result.segments);
      setMeetings((prev) =>
        prev.map((m) => {
          if (m.id !== meetingId) return m;
          const nextMinutes =
            result.duration_seconds && result.duration_seconds > 0
              ? Math.max(1, Math.round(result.duration_seconds / 60))
              : m.durationMinutes;
          return {
            ...m,
            transcriptionStatus: result.status,
            transcriptionError: result.error_message ?? undefined,
            transcriptionModel: result.model || m.transcriptionModel,
            transcriptionLanguage: result.language || m.transcriptionLanguage,
            transcriptText: result.transcript_text || m.transcriptText,
            transcribedAt: result.transcribed_at ?? m.transcribedAt,
            durationMinutes: nextMinutes,
            duration: nextMinutes > 0 ? `${nextMinutes} min` : m.duration,
            transcript: mappedLines.length > 0 ? mappedLines : m.transcript,
          };
        })
      );
    },
    []
  );

  const handleStartTranscription = async (
    meetingId: string,
    options: { model: string }
  ) => {
    if (transcribingMeetingId === meetingId) {
      return;
    }
    if (transcribingMeetingId && transcriptionMode === 'browser') {
      const msg =
        'Another browser transcription is already running. Cancel or wait for it to finish before starting a new one.';
      toast.info('Transcription already in progress', msg, {
        id: 'transcribe-busy',
      });
      throw new Error(msg);
    }

    const previousSnapshot = meetings.find((m) => m.id === meetingId);
    const controller = new AbortController();
    transcriptionAbortRef.current[meetingId] = controller;

    setTranscribingMeetingId(meetingId);
    setTranscriptionProgressByMeeting((prev) => ({
      ...prev,
      [meetingId]: {
        stage: 'fetching_media',
        progress: 0,
        detail:
          transcriptionMode === 'browser'
            ? 'Preparing browser Whisper.cpp WASM transcription...'
            : 'Starting Whisper.cpp transcription...',
      },
    }));
    setMeetings((prev) =>
      prev.map((m) =>
        m.id === meetingId
          ? { ...m, transcriptionStatus: 'processing', transcriptionError: undefined }
          : m
      )
    );
    try {
      const result = await startMeetingTranscription(meetingId, {
        model: options.model,
        signal: controller.signal,
        onProgress: (progress) => {
          setTranscriptionProgressByMeeting((prev) => ({
            ...prev,
            [meetingId]: progress,
          }));
        },
      });
      applyTranscriptionResult(meetingId, result);
      // Reload from Supabase to guarantee persisted DB state is synced
      const refreshed = await fetchMeetingById(meetingId);
      if (refreshed) {
        setMeetings((prev) =>
          prev.map((m) => (m.id === meetingId ? refreshed : m))
        );
        setHydratedMeetingIds((prev) => ({ ...prev, [meetingId]: true }));
      }
      setHydratedMeetingIds((prev) => ({ ...prev, [meetingId]: true }));

      if (result.status === 'completed') {
        toast.success(
          'Transcription completed',
          `${result.segments.length} timestamped segments saved.`,
          { id: `transcribe-${meetingId}` }
        );
      } else if (result.status === 'failed') {
        toast.error(
          'Transcription failed',
          result.error_message || 'Whisper.cpp could not transcribe this recording.',
          { id: `transcribe-error-${meetingId}` }
        );
      }
    } catch (err) {
      if (isTranscriptionCancelledError(err)) {
        setMeetings((prev) =>
          prev.map((m) =>
            m.id === meetingId
              ? {
                  ...m,
                  transcriptionStatus:
                    previousSnapshot?.transcriptionStatus === 'processing'
                      ? 'pending'
                      : previousSnapshot?.transcriptionStatus ?? 'pending',
                  transcriptionError: previousSnapshot?.transcriptionError,
                }
              : m
          )
        );
        toast.info('Transcription cancelled', 'Any previous transcript remains intact.', {
          id: `transcribe-cancelled-${meetingId}`,
        });
        return;
      }

      const message =
        err instanceof Error ? err.message : 'Whisper transcription failed.';
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                transcriptionStatus: 'failed',
                transcriptionError: message,
              }
            : m
        )
      );
      toast.error('Transcription failed', message, {
        id: `transcribe-error-${meetingId}`,
      });
      throw err;
    } finally {
      delete transcriptionAbortRef.current[meetingId];
      setTranscribingMeetingId((curr) => (curr === meetingId ? null : curr));
      setTranscriptionProgressByMeeting((prev) => {
        const next = { ...prev };
        delete next[meetingId];
        return next;
      });
    }
  };

  const handleCancelTranscription = (meetingId: string) => {
    const controller = transcriptionAbortRef.current[meetingId];
    if (controller) {
      controller.abort();
    }
  };

  const handleRefreshTranscription = async (meetingId: string) => {
    const previousStatus = meetings.find((m) => m.id === meetingId)?.transcriptionStatus;
    try {
      const result = await fetchMeetingTranscription(meetingId);
      applyTranscriptionResult(meetingId, result);
      setHydratedMeetingIds((prev) => ({ ...prev, [meetingId]: true }));
      if (result.status === 'completed' && previousStatus !== 'completed') {
        toast.success(
          'Transcription completed',
          `${result.segments.length} timestamped segments saved.`,
          { id: `transcribe-${meetingId}` }
        );
      } else if (result.status === 'failed' && previousStatus !== 'failed') {
        toast.error(
          'Transcription failed',
          result.error_message || 'Whisper.cpp could not transcribe this recording.',
          { id: `transcribe-error-${meetingId}` }
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to refresh transcription status.';
      toast.error('Failed to refresh transcription', message, {
        id: `refresh-transcribe-error-${meetingId}`,
      });
      throw err;
    }
  };

  const applySummaryResult = useCallback(
    (meetingId: string, result: BackendSummaryResponse) => {
      const mappedActions = mapBackendActionItems(result.action_items);
      setMeetings((prev) =>
        prev.map((m) => {
          if (m.id !== meetingId) return m;
          return {
            ...m,
            summaryStatus: result.status,
            summaryError: result.error_message ?? undefined,
            summaryModel: result.model || m.summaryModel,
            summarizedAt: result.summarized_at ?? m.summarizedAt,
            summaryPreview: result.preview_text || m.summaryPreview,
            executiveSummary:
              result.executive_summary.length > 0
                ? result.executive_summary
                : m.executiveSummary,
            keyDecisions: result.key_decisions,
            actionItems: mappedActions,
          };
        })
      );
    },
    []
  );

  const handleGenerateSummary = async (meetingId: string) => {
    const isRegenerating =
      meetings.find((m) => m.id === meetingId)?.summaryStatus === 'completed';

    setSummarizingMeetingId(meetingId);
    setMeetings((prev) =>
      prev.map((m) =>
        m.id === meetingId
          ? { ...m, summaryStatus: 'processing', summaryError: undefined }
          : m
      )
    );
    try {
      const result = await generateMeetingSummary(meetingId);
      applySummaryResult(meetingId, result);
      const refreshed = await fetchMeetingById(meetingId);
      if (refreshed) {
        setMeetings((prev) =>
          prev.map((m) => (m.id === meetingId ? refreshed : m))
        );
        setHydratedMeetingIds((prev) => ({ ...prev, [meetingId]: true }));
      }

      if (result.status === 'completed') {
        toast.success(
          isRegenerating ? 'AI summary regenerated' : 'AI summary generated',
          isRegenerating
            ? 'AI content updated while manual action items stayed untouched.'
            : 'Executive summary, decisions, and action items saved.',
          { id: `summary-${meetingId}` }
        );
      } else if (result.status === 'failed') {
        toast.error(
          'AI summary failed',
          result.error_message || 'Gemini could not generate the meeting summary.',
          { id: `summary-error-${meetingId}` }
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gemini summary generation failed.';
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                summaryStatus: 'failed',
                summaryError: message,
              }
            : m
        )
      );
      toast.error('AI summary failed', message, {
        id: `summary-error-${meetingId}`,
      });
      throw err;
    } finally {
      setSummarizingMeetingId(null);
    }
  };

  const handleRefreshSummary = async (meetingId: string) => {
    const previousStatus = meetings.find((m) => m.id === meetingId)?.summaryStatus;
    try {
      const result = await fetchMeetingSummary(meetingId);
      applySummaryResult(meetingId, result);
      if (result.status === 'completed' && previousStatus !== 'completed') {
        toast.success(
          'AI summary ready',
          'Synced latest summary and action items.',
          { id: `summary-${meetingId}` }
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to refresh summary status.';
      toast.error('Failed to refresh summary', message, {
        id: `refresh-summary-error-${meetingId}`,
      });
      throw err;
    }
  };

  const handleSignOut = async () => {
    Object.values(transcriptionAbortRef.current).forEach((ctrl) => ctrl.abort());
    transcriptionAbortRef.current = {};
    setTranscriptionProgressByMeeting({});
    setTranscribingMeetingId(null);
    disposeBrowserWhisperWorker();
    try {
      await signOut();
    } finally {
      setMeetings([]);
      setLoadedForUserId(null);
      setHydratedMeetingIds({});
      setHydratingMeetingId(null);
      setSearchQuery('');
      setPendingRoute(null);
      setRedirectNotice(null);
      navigate({ name: 'landing' }, { replace: true });
    }
  };

  if (
    (authLoading && (isProtectedRoute(route) || isAuthRoute(route))) ||
    (!authLoading && !user && isProtectedRoute(route))
  ) {
    return (
      <div className="relative flex min-h-screen items-center justify-center px-4">
        <AmbientBackdrop variant="app" />
        <Card tone="elevated" className="w-full max-w-sm p-8 text-center">
          <div className="flex justify-center">
            <BrandLogo />
          </div>
          <div className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-coral-600" />
            <span>
              {authLoading ? 'Restoring your session...' : 'Redirecting to sign in...'}
            </span>
          </div>
        </Card>
      </div>
    );
  }

  if (route.name === 'landing') {
    return (
      <Suspense fallback={<FullScreenRouteFallback />}>
        <LandingPage
          isAuthenticated={Boolean(user)}
          onNavigate={navigate}
          onOpenUpload={handleOpenUpload}
        />
        {uploadModalMounted && (
          <Suspense fallback={null}>
            <UploadMeetingModal
              open={uploadOpen}
              onOpenChange={setUploadOpen}
              onCreateMeeting={handleCreateMeeting}
              onOpenWorkspace={(meetingId) =>
                navigate({ name: 'workspace', meetingId })
              }
            />
          </Suspense>
        )}
      </Suspense>
    );
  }

  if (route.name === 'login') {
    return (
      <Suspense fallback={<FullScreenRouteFallback />}>
        <LoginPage
          onNavigate={navigate}
          redirectNotice={redirectNotice}
          onSuccess={() => {
            const target = pendingRoute ?? { name: 'dashboard' };
            setPendingRoute(null);
            setRedirectNotice(null);
            navigate(target, { replace: true });
          }}
        />
      </Suspense>
    );
  }

  if (route.name === 'signup') {
    return (
      <Suspense fallback={<FullScreenRouteFallback />}>
        <SignupPage
          onNavigate={navigate}
          onSuccess={() => {
            const target = pendingRoute ?? { name: 'dashboard' };
            setPendingRoute(null);
            setRedirectNotice(null);
            navigate(target, { replace: true });
          }}
        />
      </Suspense>
    );
  }

  if (!user) {
    return null;
  }

  const userName =
    profile?.full_name ||
    (typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : '');

  return (
    <>
      <AppLayout
        title={
          route.name === 'dashboard'
            ? 'Meeting Overview'
            : route.name === 'meetings'
              ? 'All Meetings'
              : 'Meeting Workspace'
        }
        subtitle={
          route.name === 'workspace'
            ? activeMeeting?.title ?? 'Select or create a meeting'
            : 'Calm meeting briefs, transcripts, and action tracking'
        }
        currentRoute={route}
        activeMeetingId={activeMeeting?.id ?? ''}
        userEmail={user.email ?? undefined}
        userName={userName}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        showSearch={route.name !== 'workspace'}
        onNavigate={navigate}
        onOpenUpload={handleOpenUpload}
        onSignOut={handleSignOut}
      >
        {route.name === 'workspace' ? (
          <Suspense fallback={<RouteLoadingCard label="Loading meeting workspace..." />}>
            <WorkspacePage
              meeting={activeMeeting}
              allMeetings={meetings}
              loading={isFetchingMeetings}
              hydratingTranscript={
                Boolean(activeMeeting) && hydratingMeetingId === activeMeeting?.id
              }
              notFoundMessage={
                requestedUuidMissing
                  ? 'This meeting was not found or belongs to another account (protected by Row Level Security).'
                  : null
              }
              transcribingMeetingId={transcribingMeetingId}
              transcriptionMode={transcriptionMode}
              transcriptionProgress={
                activeMeeting ? transcriptionProgressByMeeting[activeMeeting.id] : undefined
              }
              summarizingMeetingId={summarizingMeetingId}
              onNavigate={navigate}
              onOpenUpload={handleOpenUpload}
              onUpdateMeeting={handleUpdateMeeting}
              onDeleteMeeting={handleDeleteMeeting}
              onToggleActionItem={handleToggleActionItem}
              onAddActionItem={handleAddActionItem}
              onDeleteActionItem={handleDeleteActionItem}
              onStartTranscription={handleStartTranscription}
              onCancelTranscription={handleCancelTranscription}
              onRefreshTranscription={handleRefreshTranscription}
              onGenerateSummary={handleGenerateSummary}
              onRefreshSummary={handleRefreshSummary}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<RouteLoadingCard label="Loading dashboard..." />}>
            <DashboardPage
              mode={route.name === 'meetings' ? 'meetings' : 'overview'}
              meetings={meetings}
              loading={isFetchingMeetings}
              error={meetingsError}
              onRetry={() => void loadMeetings()}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onNavigate={navigate}
              onOpenUpload={handleOpenUpload}
              onDropMediaFile={handleDropMediaFile}
            />
          </Suspense>
        )}
      </AppLayout>

      {uploadModalMounted && (
        <Suspense fallback={null}>
          <UploadMeetingModal
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            onCreateMeeting={handleCreateMeeting}
            onOpenWorkspace={(meetingId) =>
              navigate({ name: 'workspace', meetingId })
            }
            initialFile={droppedFile}
            onConsumeInitialFile={() => setDroppedFile(null)}
          />
        </Suspense>
      )}
    </>
  );
}

export default App;

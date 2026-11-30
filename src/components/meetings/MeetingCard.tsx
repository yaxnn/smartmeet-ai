import {
  ArrowUpRight,
  Calendar,
  CheckSquare,
  Clock,
  FileAudio,
  Mic2,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { cn, formatInitials } from '@/lib/utils';
import type { Meeting, Participant } from '@/types/meeting';

interface MeetingCardProps {
  meeting: Meeting;
  onOpen: (meetingId: string) => void;
}

function getStatusVariant(status: Meeting['status']) {
  switch (status) {
    case 'Action Ready':
      return 'sage';
    case 'Summarized':
      return 'coral';
    case 'Draft':
      return 'amber';
  }
}

function getAvatarTone(tone: Participant['tone']) {
  switch (tone) {
    case 'coral':
      return 'bg-coral-100 text-coral-700 border-coral-200';
    case 'sage':
      return 'bg-[#EAF4EE] text-[#1F6B47] border-[#C6E3D2]';
    case 'amber':
      return 'bg-[#FFF3E6] text-[#A45112] border-[#F7D7B5]';
    case 'slate':
      return 'bg-canvas text-ink-secondary border-border-strong';
  }
}

function getPipelineChip(
  status: 'pending' | 'processing' | 'completed' | 'failed' | undefined,
  labels: {
    completed: string;
    processing: string;
    failed: string;
    pending: string;
  }
) {
  switch (status) {
    case 'completed':
      return {
        label: labels.completed,
        classes: 'border-[#C6E3D2] bg-[#EAF4EE] text-[#1F6B47]',
      };
    case 'processing':
      return {
        label: labels.processing,
        classes: 'border-[#F7D7B5] bg-[#FFF3E6] text-[#A45112]',
      };
    case 'failed':
      return {
        label: labels.failed,
        classes: 'border-coral-200/80 bg-coral-50 text-coral-700',
      };
    case 'pending':
    default:
      return {
        label: labels.pending,
        classes: 'border-border bg-canvas text-ink-muted',
      };
  }
}

export function MeetingCard({ meeting, onOpen }: MeetingCardProps) {
  const openTasks = meeting.actionItems.filter((item) => !item.completed).length;
  const hasMedia = Boolean(meeting.mediaStoragePath);
  const transcriptChip = getPipelineChip(meeting.transcriptionStatus, {
    completed: 'Transcribed',
    processing: 'Transcribing',
    failed: 'Transcript failed',
    pending: 'No transcript',
  });
  const summaryChip = getPipelineChip(meeting.summaryStatus, {
    completed: 'AI Summary',
    processing: 'Summarizing',
    failed: 'Summary failed',
    pending: 'Summary pending',
  });

  return (
    <Card
      interactive
      onClick={() => onOpen(meeting.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(meeting.id);
        }
      }}
      className="group flex h-full flex-col justify-between p-5 sm:p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant={getStatusVariant(meeting.status)}>{meeting.status}</Badge>
            <Badge variant="slate">{meeting.category}</Badge>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors group-hover:text-coral-600">
            <span>Workspace</span>
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </span>
        </div>

        <h3 className="mt-3.5 text-base font-semibold tracking-tight text-ink transition-colors group-hover:text-coral-700">
          {meeting.title}
        </h3>

        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-secondary">
          {meeting.summaryPreview}
        </p>

        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              hasMedia
                ? 'border-[#C6E3D2] bg-[#EAF4EE] text-[#1F6B47]'
                : 'border-border bg-canvas text-ink-muted'
            )}
          >
            <FileAudio className="h-3 w-3" />
            <span>
              {hasMedia ? meeting.mediaFormat || 'Media ready' : 'No media'}
            </span>
          </span>

          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              transcriptChip.classes
            )}
          >
            <Mic2 className="h-3 w-3" />
            <span>{transcriptChip.label}</span>
          </span>

          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              summaryChip.classes
            )}
          >
            <Sparkles className="h-3 w-3" />
            <span>{summaryChip.label}</span>
          </span>
        </div>
      </div>

      <div className="mt-5 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center -space-x-2">
            {meeting.participants.slice(0, 4).map((person) => (
              <span
                key={person.id}
                title={`${person.name} (${person.role})`}
                className={cn(
                  'inline-flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold ring-2 ring-surface',
                  getAvatarTone(person.tone)
                )}
              >
                {formatInitials(person.name)}
              </span>
            ))}
            {meeting.participants.length > 4 && (
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-canvas text-[11px] font-medium text-ink-muted ring-2 ring-surface">
                +{meeting.participants.length - 4}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-ink-muted tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              {meeting.dateLabel}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {meeting.duration}
            </span>
            <span className="inline-flex items-center gap-1 text-ink-secondary">
              <CheckSquare className="h-3.5 w-3.5 text-coral-600" />
              {openTasks} open
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

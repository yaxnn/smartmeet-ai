export type MeetingStatus = 'Summarized' | 'Action Ready' | 'Draft';

export type TranscriptionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type SummaryStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type ActionItemSource = 'manual' | 'ai';

export type MeetingCategory = 'Product' | 'Design' | 'Engineering' | 'Customer';

export interface Participant {
  id: string;
  name: string;
  role: string;
  tone: 'coral' | 'slate' | 'sage' | 'amber';
}

export interface ActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  completed: boolean;
  source?: ActionItemSource;
}

export interface TranscriptLine {
  id: string;
  speaker: string;
  role: string;
  timestamp: string;
  startMs?: number;
  endMs?: number;
  text: string;
}

export interface Meeting {
  id: string;
  userId?: string;
  title: string;
  category: MeetingCategory;
  dateLabel: string;
  timeRange: string;
  duration: string;
  durationMinutes: number;
  status: MeetingStatus;
  transcriptionStatus?: TranscriptionStatus;
  transcriptionError?: string;
  transcriptionModel?: string;
  transcriptionLanguage?: string;
  transcriptText?: string;
  transcribedAt?: string | null;
  summaryStatus?: SummaryStatus;
  summaryError?: string;
  summaryModel?: string;
  summarizedAt?: string | null;
  audioFileName: string;
  mediaStorageBucket?: string;
  mediaStoragePath?: string;
  mediaFormat?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  mediaDurationSeconds?: number | null;
  notes?: string;
  createdAt?: string;
  participants: Participant[];
  summaryPreview: string;
  executiveSummary: string[];
  keyDecisions: string[];
  actionItems: ActionItem[];
  transcript: TranscriptLine[];
}

export interface DashboardStat {
  id: string;
  label: string;
  value: string;
  delta: string;
  helper: string;
}

export type AppRoute =
  | { name: 'landing' }
  | { name: 'login' }
  | { name: 'signup' }
  | { name: 'dashboard' }
  | { name: 'meetings' }
  | { name: 'workspace'; meetingId: string };

import {
  getAuthenticatedBearerToken,
  getBackendBaseUrl,
  parseBackendError,
} from '@/lib/backendApi';
import type { ActionItem, ActionItemSource, SummaryStatus } from '@/types/meeting';

export interface BackendSummaryActionItem {
  id: string | null;
  task: string;
  owner_name: string;
  due_date_label: string;
  completed: boolean;
  source: ActionItemSource;
}

export interface BackendSummaryResponse {
  meeting_id: string;
  user_id: string;
  status: SummaryStatus;
  model: string;
  preview_text: string;
  executive_summary: string[];
  key_decisions: string[];
  action_items: BackendSummaryActionItem[];
  error_message: string | null;
  summarized_at: string | null;
}

export interface GenerateSummaryOptions {
  model?: string;
}

export function mapBackendActionItems(
  items: BackendSummaryActionItem[]
): ActionItem[] {
  return items.map((item, idx) => ({
    id: item.id || `action-${idx}-${Date.now()}`,
    task: item.task,
    owner: item.owner_name || 'Unassigned',
    dueDate: item.due_date_label || 'TBD',
    completed: Boolean(item.completed),
    source: item.source === 'ai' ? 'ai' : 'manual',
  }));
}

export async function fetchMeetingSummary(
  meetingId: string
): Promise<BackendSummaryResponse> {
  const token = await getAuthenticatedBearerToken();
  const res = await fetch(
    `${getBackendBaseUrl()}/api/v1/summaries/${encodeURIComponent(meetingId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (!res.ok) {
    throw new Error(await parseBackendError(res));
  }

  return (await res.json()) as BackendSummaryResponse;
}

export async function generateMeetingSummary(
  meetingId: string,
  options: GenerateSummaryOptions = {}
): Promise<BackendSummaryResponse> {
  const token = await getAuthenticatedBearerToken();
  const res = await fetch(
    `${getBackendBaseUrl()}/api/v1/summaries/${encodeURIComponent(meetingId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: options.model || undefined,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(await parseBackendError(res));
  }

  return (await res.json()) as BackendSummaryResponse;
}

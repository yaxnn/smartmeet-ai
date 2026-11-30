import {
  getAuthenticatedBearerToken,
  getBackendBaseUrl,
  parseBackendError,
} from '@/lib/backendApi';

export interface QAConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AskMeetingQuestionInput {
  question: string;
  history?: QAConversationTurn[];
  model?: string;
}

export interface MeetingQuestionResponse {
  meeting_id: string;
  user_id: string;
  question: string;
  answer: string;
  answer_found: boolean;
  referenced_timestamps: string[];
  model: string;
  context_truncated: boolean;
  context_limitation_note: string | null;
}

export async function askMeetingQuestion(
  meetingId: string,
  input: AskMeetingQuestionInput
): Promise<MeetingQuestionResponse> {
  const token = await getAuthenticatedBearerToken();
  const res = await fetch(
    `${getBackendBaseUrl()}/api/v1/qa/${encodeURIComponent(meetingId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        question: input.question,
        history: input.history ?? [],
        model: input.model || undefined,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(await parseBackendError(res));
  }

  return (await res.json()) as MeetingQuestionResponse;
}

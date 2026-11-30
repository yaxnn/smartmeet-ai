import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { QAConversationTurn } from '@/services/qaService';
import type { TranscriptLine } from '@/types/meeting';

export interface QAExchangeItem {
  id: string;
  question: string;
  answer: string;
  answerFound: boolean;
  referencedTimestamps: string[];
  model: string;
  contextTruncated: boolean;
  contextLimitationNote: string | null;
}

interface AskAiPanelProps {
  meetingTitle: string;
  hasTranscript: boolean;
  transcriptLines: TranscriptLine[];
  exchanges: QAExchangeItem[];
  onAskQuestion: (
    question: string,
    history: QAConversationTurn[]
  ) => Promise<void>;
  onClearSession: () => void;
  onSelectTimestamp: (timestamp: string) => void;
  onGoToTranscript: () => void;
}

const SUGGESTED_QUESTIONS = [
  'What were the main decisions made?',
  'What action items or commitments were mentioned?',
  'Were any blockers, risks, or deadlines raised?',
  'Summarize what each speaker focused on.',
];

const MAX_QUESTION_CHARS = 2000;
const MAX_HISTORY_TURNS = 6;

export function AskAiPanel({
  meetingTitle,
  hasTranscript,
  transcriptLines,
  exchanges,
  onAskQuestion,
  onClearSession,
  onSelectTimestamp,
  onGoToTranscript,
}: AskAiPanelProps) {
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const segmentTimestampSet = new Set(
    transcriptLines.map((line) => line.timestamp.trim()).filter(Boolean)
  );

  useEffect(() => {
    if (exchanges.length > 0 && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [exchanges.length]);

  const buildRecentHistory = (): QAConversationTurn[] => {
    const turns: QAConversationTurn[] = [];
    for (const item of exchanges) {
      turns.push({ role: 'user', content: item.question });
      turns.push({ role: 'assistant', content: item.answer });
    }
    return turns.slice(-MAX_HISTORY_TURNS);
  };

  const submitQuestion = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || submitting || !hasTranscript) return;

    setError(null);
    setSubmitting(true);
    try {
      await onAskQuestion(trimmed, buildRecentHistory());
      if (rawText === question) {
        setQuestion('');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to answer your question right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuestion(question);
    }
  };

  return (
    <div className="space-y-4">
      {/* Grounded Q&A Control Header */}
      <Card tone="muted" className="p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <MessageSquare className="h-4 w-4 shrink-0 text-coral-600" />
              <span className="text-sm font-semibold text-ink">
                Ask AI about this Meeting
              </span>
              <Badge variant="coral">Grounded Q&amp;A</Badge>
              {exchanges.length > 0 && (
                <Badge variant="slate">Session · {exchanges.length}</Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">
              Ask questions about <span className="font-medium text-ink">{meetingTitle}</span>.
              Answers are grounded strictly in the saved transcript and meeting records for this session.
            </p>
          </div>

          {exchanges.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClearSession}
              disabled={submitting}
              className="shrink-0 self-start sm:self-center"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear Session</span>
            </Button>
          )}
        </div>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-coral-300 bg-coral-50 px-4 py-3 text-xs font-medium text-coral-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!hasTranscript ? (
        <Card tone="elevated" className="p-8 text-center sm:p-10">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-surface-warm text-coral-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-ink">
            Transcript required before asking AI
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
            To guarantee accurate, grounded answers with real timestamp citations, first transcribe the meeting audio with Whisper.cpp.
          </p>
          <div className="mt-4">
            <Button variant="secondary" size="sm" onClick={onGoToTranscript}>
              <span>Go to Transcript Tab</span>
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* Suggested Starter Prompts & Session Conversation Thread */}
          {exchanges.length === 0 ? (
            <Card tone="elevated" className="p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Suggested Questions
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitQuestion(prompt)}
                    className="rounded-xl border border-border bg-surface-warm px-3 py-2 text-left text-xs font-medium text-ink-secondary transition-colors hover:border-coral-300 hover:bg-coral-50/60 hover:text-ink disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {exchanges.map((item) => (
                <div key={item.id} className="space-y-2.5">
                  {/* User Question */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-border-strong bg-surface-warm px-4 py-3 text-sm text-ink shadow-soft">
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {item.question}
                      </p>
                    </div>
                  </div>

                  {/* Assistant Grounded Answer */}
                  <Card tone="elevated" className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-coral-600">
                          <Sparkles className="h-3.5 w-3.5" />
                          SmartMeet AI
                        </span>
                        {!item.answerFound && (
                          <Badge variant="amber">Not Found in Meeting Record</Badge>
                        )}
                      </div>
                      {item.model && (
                        <span className="text-[11px] text-ink-muted">
                          {item.model}
                        </span>
                      )}
                    </div>

                    {item.contextTruncated && item.contextLimitationNote && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{item.contextLimitationNote}</span>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">
                      {item.answer}
                    </p>

                    {item.referencedTimestamps.length > 0 && (
                      <div className="border-t border-border pt-3">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                          Referenced Transcript Timestamps
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {item.referencedTimestamps.map((ts) => {
                            const canJump = segmentTimestampSet.has(ts);
                            return canJump ? (
                              <button
                                key={ts}
                                type="button"
                                onClick={() => onSelectTimestamp(ts)}
                                title={`Jump to ${ts} in Transcript`}
                                className="inline-flex items-center gap-1 rounded-lg border border-coral-200 bg-coral-50/70 px-2.5 py-1 text-xs font-medium text-coral-700 tabular-nums transition-colors hover:border-coral-300 hover:bg-coral-100/80"
                              >
                                <Clock className="h-3 w-3" />
                                <span>{ts}</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            ) : (
                              <Badge key={ts} variant="slate" className="tabular-nums">
                                <Clock className="h-3 w-3" />
                                <span>{ts}</span>
                              </Badge>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </Card>
                </div>
              ))}
              <div ref={threadEndRef} />
            </div>
          )}

          {/* Question Input Form */}
          <Card tone="elevated" className="p-4">
            <form onSubmit={handleSubmit} className="space-y-3">
              <label htmlFor="ask-ai-question-input" className="sr-only">
                Ask a question about this meeting
              </label>
              <Textarea
                id="ask-ai-question-input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={MAX_QUESTION_CHARS}
                disabled={submitting}
                placeholder="Ask about decisions, speaker points, deadlines, or anything discussed in this meeting..."
                className={cn(
                  'min-h-[82px] resize-y',
                  submitting && 'opacity-70'
                )}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-ink-muted tabular-nums">
                  Press Enter to send · Shift+Enter for new line ·{' '}
                  {question.length}/{MAX_QUESTION_CHARS}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!question.trim() || submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Analyzing...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Ask AI</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}

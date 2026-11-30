import { motion } from 'framer-motion';
import { ArrowUpRight, CheckCircle2, Clock, Mic, Sparkles, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AppRoute } from '@/types/meeting';

interface HeroSectionProps {
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
}

const WAVEFORM_BARS = [24, 48, 34, 68, 52, 82, 44, 64, 90, 56, 38, 72, 46, 62, 32, 54, 40, 26];

export function HeroSection({ onNavigate, onOpenUpload }: HeroSectionProps) {
  return (
    <section id="top" className="relative overflow-hidden pb-20 pt-14 sm:pt-20 lg:pb-28 lg:pt-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Editorial Hero Copy */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6"
          >
            <Badge variant="coral" className="px-3 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Calm Meeting Intelligence</span>
            </Badge>

            <h1 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.03em] text-ink sm:text-5xl lg:text-[54px]">
              Turn dense team calls into{' '}
              <span className="bg-gradient-to-r from-coral-600 via-coral-500 to-[#FF8A4C] bg-clip-text text-transparent">
                calm, clear decisions.
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
              SmartMeet AI distills recordings into structured executive briefs,
              speaker-attributed transcripts, and accountable action items—crafted in a
              warm, distraction-free workspace.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Button
                size="xl"
                onClick={() => onNavigate({ name: 'dashboard' })}
              >
                <span>Explore Dashboard</span>
                <ArrowUpRight className="h-4 w-4" />
              </Button>
              <Button variant="secondary" size="xl" onClick={onOpenUpload}>
                <Upload className="h-4 w-4 text-coral-600" />
                <span>Upload Meeting</span>
              </Button>
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-6 text-xs text-ink-muted">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-coral-500" />
                <span>Warm editorial surfaces</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#3B8B62]" />
                <span>Speaker-ready workspace</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-ink-secondary" />
                <span>Whisper.cpp &amp; Gemini AI</span>
              </div>
            </div>
          </motion.div>

          {/* Interactive Product Preview Card */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="relative lg:col-span-6"
          >
            {/* Coral blurred accent orb behind card */}
            <div
              aria-hidden="true"
              className="absolute -right-8 -top-8 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.34)_0%,rgba(255,142,84,0.16)_52%,transparent_75%)] blur-2xl"
            />

            <Card
              tone="elevated"
              className="relative overflow-hidden rounded-3xl border-border-strong p-6 shadow-[0_24px_60px_-20px_rgba(23,27,34,0.14)] sm:p-7"
            >
              <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="sage">Action Ready</Badge>
                    <span className="text-xs text-ink-muted tabular-nums">45 min · 4 speakers</span>
                  </div>
                  <h2 className="mt-2 text-base font-semibold tracking-tight text-ink sm:text-lg">
                    Q4 Product Roadmap Alignment
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'workspace', meetingId: '' })}
                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-coral-300 hover:text-coral-600"
                >
                  <span>Open</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Audio Waveform Preview */}
              <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-surface-warm px-4 py-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full coral-gradient text-white">
                  <Mic className="h-3.5 w-3.5" />
                </div>
                <div className="flex flex-1 items-center gap-1 overflow-hidden">
                  {WAVEFORM_BARS.map((height, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.round(height * 0.28)}px` }}
                      className={
                        idx < 10
                          ? 'w-1.5 flex-1 rounded-full bg-coral-500/85'
                          : 'w-1.5 flex-1 rounded-full bg-ink/15'
                      }
                    />
                  ))}
                </div>
                <span className="text-xs font-medium text-ink-muted tabular-nums">18:42</span>
              </div>

              {/* AI Brief Snippet */}
              <div className="mt-5 rounded-2xl border border-border bg-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-coral-600">
                    Executive Summary
                  </span>
                  <span className="text-[11px] text-ink-muted">Structured Preview</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                  Aligned on latency budgets and rollout milestones, with Whisper
                  timestamped transcripts, Gemini summaries, and grounded Q&amp;A.
                </p>
              </div>

              {/* Extracted Action Items */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2A7C54]" />
                    <span className="truncate text-xs font-medium text-ink">
                      Finalize UI token specification & component kit
                    </span>
                  </div>
                  <Badge variant="slate" className="shrink-0">Priya · Nov 29</Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="h-4 w-4 shrink-0 text-coral-500" />
                    <span className="truncate text-xs font-medium text-ink">
                      Define Whisper diarization schema contract
                    </span>
                  </div>
                  <Badge variant="coral" className="shrink-0">Marcus · Dec 03</Badge>
                </div>
              </div>
            </Card>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

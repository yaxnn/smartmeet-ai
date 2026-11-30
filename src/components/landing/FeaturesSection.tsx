import { motion } from 'framer-motion';
import {
  ArrowRight,
  CheckSquare,
  Compass,
  FolderSearch,
  Mic2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AppRoute } from '@/types/meeting';

interface FeaturesSectionProps {
  onNavigate: (route: AppRoute) => void;
}

const FEATURES = [
  {
    icon: Mic2,
    title: 'Speaker-Aware Transcripts',
    tag: 'Whisper.cpp',
    description:
      'Local Whisper transcription with structured timestamp anchors designed for fast scanning and citation jumps.',
  },
  {
    icon: Sparkles,
    title: 'Executive Brief Synthesis',
    tag: 'Gemini AI',
    description:
      'Structured takeaways, confirmed decisions, and grounded Ask AI answers so stakeholders align in 30 seconds.',
  },
  {
    icon: CheckSquare,
    title: 'Accountable Action Items',
    tag: 'Interactive UI',
    description:
      'Track owners, target dates, and completion states right inside the meeting workspace without juggling separate spreadsheets.',
  },
  {
    icon: FolderSearch,
    title: 'Instant Meeting Retrieval',
    tag: 'Overview Search',
    description:
      'Filter recent calls by status, team category, title, or participant across a responsive dashboard layout.',
  },
  {
    icon: Compass,
    title: 'Focused Workspace Architecture',
    tag: 'Modular Shell',
    description:
      'Switch seamlessly between Overview, All Meetings, and individual Meeting Workspaces with persistent navigation.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by Default',
    tag: 'Supabase RLS',
    description:
      'Row Level Security, private media storage, and backend-only AI keys protect every workspace and recording.',
  },
];

export function FeaturesSection({ onNavigate }: FeaturesSectionProps) {
  return (
    <section id="features" className="pb-24 pt-8">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-coral-600">
              Core Capabilities
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-4xl">
              Everything needed for calm post-meeting clarity.
            </h2>
          </div>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => onNavigate({ name: 'dashboard' })}
          >
            <span>Open Application Dashboard</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-50px' }}
                transition={{ duration: 0.4, delay: idx * 0.05 }}
              >
                <Card tone="elevated" className="h-full p-6" interactive>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-warm text-ink">
                      <Icon className="h-4 w-4 text-coral-600" />
                    </div>
                    <Badge variant="slate">{feature.tag}</Badge>
                  </div>
                  <h3 className="mt-5 text-base font-semibold tracking-tight text-ink">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    {feature.description}
                  </p>
                </Card>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

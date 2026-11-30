import { motion } from 'framer-motion';
import { AudioLines, FileText, Layers } from 'lucide-react';
import { Card } from '@/components/ui/card';

const WORKFLOW_STEPS = [
  {
    step: '01',
    icon: AudioLines,
    title: 'Capture or Upload',
    description:
      'Drop audio recordings from Zoom, Meet, or studio memos into an uncluttered modal with participant context.',
  },
  {
    step: '02',
    icon: FileText,
    title: 'Diarize & Synthesize',
    description:
      'Designed around clean speaker attribution and executive summaries so every decision reads like an editorial brief.',
  },
  {
    step: '03',
    icon: Layers,
    title: 'Act Without Noise',
    description:
      'Review owners, due dates, and exact transcript moments side-by-side inside a unified meeting workspace.',
  },
];

export function ProductIntroSection() {
  return (
    <section id="product" className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-coral-600">
            Product Philosophy
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-4xl">
            Built to feel like a quiet study, not a noisy telemetry board.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-ink-secondary">
            Every surface pairs restful grey-blue margins with warm off-white paper tones
            and subtle coral highlights—keeping attention on what was decided and who owns what next.
          </p>
        </div>

        <div id="workflow" className="mt-12 grid gap-6 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.45, delay: idx * 0.08 }}
              >
                <Card className="h-full p-6 sm:p-7" interactive>
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-coral-200/70 bg-coral-50 text-coral-600">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-xs font-semibold tracking-wider text-ink-muted tabular-nums">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="mt-6 text-lg font-semibold tracking-tight text-ink">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
                    {item.description}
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

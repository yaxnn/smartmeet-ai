import { motion } from 'framer-motion';
import { CheckCircle2, Clock, FileAudio, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui/card';
import type { DashboardStat } from '@/types/meeting';

interface StatsGridProps {
  stats: DashboardStat[];
  loading?: boolean;
}

const STAT_ICONS = [FileAudio, Clock, CheckCircle2, Sparkles];

export function StatsGrid({ stats, loading = false }: StatsGridProps) {
  if (loading) {
    return (
      <div
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Loading meeting statistics"
      >
        {[0, 1, 2, 3].map((idx) => (
          <Card key={idx} className="h-full animate-pulse p-5" tone="elevated">
            <div className="flex items-start justify-between gap-3">
              <div className="h-3.5 w-24 rounded-md bg-canvas-muted" />
              <div className="h-8 w-8 shrink-0 rounded-xl bg-canvas-muted" />
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <div className="h-7 w-16 rounded-lg bg-canvas-muted" />
              <div className="h-5 w-16 rounded-full bg-canvas-muted" />
            </div>
            <div className="mt-3 h-3 w-36 rounded-md bg-canvas-muted/80" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map((stat, idx) => {
        const Icon = STAT_ICONS[idx % STAT_ICONS.length];
        return (
          <motion.div
            key={stat.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: idx * 0.05 }}
          >
            <Card className="h-full p-5" tone="elevated">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-ink-muted">{stat.label}</span>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-warm text-coral-600">
                  <Icon className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {stat.value}
                </span>
                <span className="rounded-full bg-coral-50 px-2 py-0.5 text-[11px] font-medium text-coral-700">
                  {stat.delta}
                </span>
              </div>

              <p className="mt-2 text-xs text-ink-muted">{stat.helper}</p>
            </Card>
          </motion.div>
        );
      })}
    </div>
  );
}

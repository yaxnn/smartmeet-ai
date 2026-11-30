import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AlertTriangle, Sparkles } from 'lucide-react';
import { AmbientBackdrop } from '@/components/common/AmbientBackdrop';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import type { AppRoute } from '@/types/meeting';

interface AuthLayoutProps {
  badgeLabel: string;
  title: string;
  subtitle: string;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

export function AuthLayout({
  badgeLabel,
  title,
  subtitle,
  onNavigate,
  children,
}: AuthLayoutProps) {
  const { isConfigured } = useAuth();

  return (
    <div className="relative flex min-h-screen flex-col justify-between px-4 py-8 sm:px-6">
      <AmbientBackdrop variant="hero" />

      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate({ name: 'landing' })}
          className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
        >
          <BrandLogo />
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ name: 'landing' })}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-surface/85 px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-elevated hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Home</span>
        </button>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto my-10 w-full max-w-md"
      >
        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.28)_0%,rgba(255,134,71,0.12)_50%,transparent_75%)] blur-2xl"
          />

          <Card
            tone="elevated"
            className="relative rounded-3xl border-border-strong p-6 shadow-[0_24px_60px_-20px_rgba(23,27,34,0.14)] sm:p-8"
          >
            <Badge variant="coral">
              <Sparkles className="h-3 w-3" />
              <span>{badgeLabel}</span>
            </Badge>

            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
              {subtitle}
            </p>

            {!isConfigured && (
              <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#F7D7B5] bg-[#FFF3E6] px-3.5 py-3 text-xs text-[#A45112]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Supabase not configured</p>
                  <p className="mt-0.5 leading-relaxed">
                    Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{' '}
                    <code className="font-mono">.env</code> and restart the dev server.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6">{children}</div>
          </Card>
        </div>
      </motion.div>

      <p className="text-center text-xs text-ink-muted">
        SmartMeet AI · Secured with Supabase Auth & PostgreSQL Row Level Security
      </p>
    </div>
  );
}

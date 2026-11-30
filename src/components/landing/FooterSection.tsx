import { ArrowRight } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/ui/button';
import type { AppRoute } from '@/types/meeting';

interface FooterSectionProps {
  onNavigate: (route: AppRoute) => void;
}

export function FooterSection({ onNavigate }: FooterSectionProps) {
  return (
    <footer className="border-t border-border bg-surface/70 py-12 backdrop-blur-sm">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-border-strong bg-surface-elevated p-8 shadow-card sm:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.22)_0%,transparent_72%)] blur-2xl"
          />
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-lg">
              <h3 className="text-2xl font-semibold tracking-tight text-ink">
                Ready to step inside the SmartMeet AI workspace?
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                Upload recordings, generate Whisper transcripts and Gemini briefs, ask
                grounded questions, and export clean reports.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => onNavigate({ name: 'workspace', meetingId: '' })}
              >
                View Workspace
              </Button>
              <Button size="lg" onClick={() => onNavigate({ name: 'dashboard' })}>
                <span>Launch Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 sm:flex-row">
          <BrandLogo />
          <p className="text-xs text-ink-muted">
            SmartMeet AI · Private Supabase Workspace, Whisper.cpp &amp; Gemini Intelligence
          </p>
        </div>
      </div>
    </footer>
  );
}

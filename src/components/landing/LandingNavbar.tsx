import { ArrowRight } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/ui/button';
import type { AppRoute } from '@/types/meeting';

interface LandingNavbarProps {
  isAuthenticated: boolean;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
}

export function LandingNavbar({
  isAuthenticated,
  onNavigate,
  onOpenUpload,
}: LandingNavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-canvas/75 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <a href="#top" className="focus-visible:outline-none">
          <BrandLogo />
        </a>

        <nav
          aria-label="Landing navigation"
          className="hidden items-center gap-7 text-sm font-medium text-ink-secondary md:flex"
        >
          <a href="#product" className="transition-colors hover:text-ink">
            Product
          </a>
          <a href="#features" className="transition-colors hover:text-ink">
            Capabilities
          </a>
          <a href="#workflow" className="transition-colors hover:text-ink">
            Workflow
          </a>
          <button
            type="button"
            onClick={() => onNavigate({ name: 'workspace', meetingId: '' })}
            className="transition-colors hover:text-ink"
          >
            Workspace Preview
          </button>
        </nav>

        <div className="flex items-center gap-2.5">
          {isAuthenticated ? (
            <>
              <Button
                variant="ghost"
                size="md"
                onClick={onOpenUpload}
                className="hidden sm:inline-flex"
              >
                Upload Meeting
              </Button>
              <Button
                variant="dark"
                size="md"
                onClick={() => onNavigate({ name: 'dashboard' })}
              >
                <span>Open Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="md"
                onClick={() => onNavigate({ name: 'login' })}
              >
                Sign In
              </Button>
              <Button
                variant="dark"
                size="md"
                onClick={() => onNavigate({ name: 'signup' })}
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

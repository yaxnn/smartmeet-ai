import {
  FileAudio,
  FolderKanban,
  Home,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/ui/button';
import { cn, formatInitials } from '@/lib/utils';
import type { AppRoute } from '@/types/meeting';

interface AppSidebarProps {
  currentRoute: AppRoute;
  activeMeetingId: string;
  userEmail?: string;
  userName?: string;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
  onSignOut: () => Promise<void> | void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  route: AppRoute;
  match: (route: AppRoute) => boolean;
}

export function AppSidebar({
  currentRoute,
  activeMeetingId,
  userEmail,
  userName,
  onNavigate,
  onOpenUpload,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: AppSidebarProps) {
  const navItems: NavItem[] = [
    {
      id: 'overview',
      label: 'Overview',
      icon: LayoutDashboard,
      route: { name: 'dashboard' },
      match: (r) => r.name === 'dashboard',
    },
    {
      id: 'meetings',
      label: 'All Meetings',
      icon: FolderKanban,
      route: { name: 'meetings' },
      match: (r) => r.name === 'meetings',
    },
    {
      id: 'workspace',
      label: 'Meeting Workspace',
      icon: FileAudio,
      route: { name: 'workspace', meetingId: activeMeetingId },
      match: (r) => r.name === 'workspace',
    },
  ];

  const handleNav = (route: AppRoute) => {
    onNavigate(route);
    onCloseMobile();
  };

  const displayName = userName?.trim() || userEmail || 'Signed in';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center justify-between px-2 py-1.5">
          <button
            type="button"
            onClick={() => handleNav({ name: 'landing' })}
            className="rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
          >
            <BrandLogo />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-xl p-1.5 text-ink-muted hover:bg-canvas hover:text-ink lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5">
          <Button
            onClick={() => {
              onCloseMobile();
              onOpenUpload();
            }}
            className="w-full justify-center"
            size="lg"
          >
            <Upload className="h-4 w-4" />
            Upload Meeting
          </Button>
        </div>

        <div className="mt-7">
          <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
            Workspace
          </p>
          <nav className="mt-2 space-y-1" aria-label="Main application navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.match(currentRoute);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150',
                    isActive
                      ? 'border border-border bg-surface-elevated text-ink shadow-soft'
                      : 'border border-transparent text-ink-secondary hover:bg-surface/70 hover:text-ink'
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0 transition-colors',
                      isActive ? 'text-coral-600' : 'text-ink-muted'
                    )}
                  />
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-coral-500" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-surface-warm p-3.5">
          <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-[radial-gradient(circle,rgba(255,90,54,0.18)_0%,transparent_70%)] blur-xl" />
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-coral-200 bg-coral-50 text-xs font-semibold text-coral-700">
              {formatInitials(displayName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-ink">{displayName}</p>
              {userEmail && (
                <p className="truncate text-[11px] text-ink-muted">{userEmail}</p>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border/80 pt-2.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1F6B47]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>RLS Active</span>
            </span>
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                void onSignOut();
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-elevated hover:text-coral-600"
            >
              <LogOut className="h-3 w-3" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleNav({ name: 'landing' })}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface/70 hover:text-ink"
        >
          <Home className="h-3.5 w-3.5" />
          <span>Back to Landing Page</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface/85 backdrop-blur-md lg:block print:hidden">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#171B22]/30 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-border bg-surface shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}

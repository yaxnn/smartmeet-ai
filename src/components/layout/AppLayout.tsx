import { useState, type ReactNode } from 'react';
import { AmbientBackdrop } from '@/components/common/AmbientBackdrop';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { AppTopBar } from '@/components/layout/AppTopBar';
import type { AppRoute } from '@/types/meeting';

interface AppLayoutProps {
  title: string;
  subtitle: string;
  currentRoute: AppRoute;
  activeMeetingId: string;
  userEmail?: string;
  userName?: string;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  showSearch?: boolean;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
  onSignOut: () => Promise<void> | void;
  children: ReactNode;
}

export function AppLayout({
  title,
  subtitle,
  currentRoute,
  activeMeetingId,
  userEmail,
  userName,
  searchQuery,
  onSearchChange,
  showSearch = true,
  onNavigate,
  onOpenUpload,
  onSignOut,
  children,
}: AppLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="relative flex min-h-screen">
      <AmbientBackdrop variant="app" />

      <AppSidebar
        currentRoute={currentRoute}
        activeMeetingId={activeMeetingId}
        userEmail={userEmail}
        userName={userName}
        onNavigate={onNavigate}
        onOpenUpload={onOpenUpload}
        onSignOut={onSignOut}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopBar
          title={title}
          subtitle={subtitle}
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          showSearch={showSearch}
          onOpenMobileNav={() => setMobileOpen(true)}
          onOpenUpload={onOpenUpload}
          onSignOut={onSignOut}
        />

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

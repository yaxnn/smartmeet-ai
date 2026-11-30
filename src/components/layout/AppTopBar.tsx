import { LogOut, Menu, Search, Upload, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface AppTopBarProps {
  title: string;
  subtitle: string;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  showSearch?: boolean;
  onOpenMobileNav: () => void;
  onOpenUpload: () => void;
  onSignOut: () => Promise<void> | void;
}

export function AppTopBar({
  title,
  subtitle,
  searchQuery = '',
  onSearchChange,
  showSearch = true,
  onOpenMobileNav,
  onOpenUpload,
  onSignOut,
}: AppTopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-canvas/80 backdrop-blur-md print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-surface text-ink-secondary hover:bg-surface-elevated hover:text-ink lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-base font-semibold tracking-tight text-ink sm:text-lg">
                {title}
              </h1>
              <Badge variant="sage" className="hidden sm:inline-flex">
                Supabase Sync
              </Badge>
            </div>
            <p className="truncate text-xs text-ink-muted">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {showSearch && onSearchChange && (
            <div className="hidden w-64 md:block">
              <Input
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="Search meetings"
                placeholder="Search meetings, notes, tasks..."
                leadingIcon={<Search className="h-4 w-4" />}
                trailingAction={
                  searchQuery ? (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear search"
                      className="rounded-lg p-1 text-ink-muted transition-colors hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : undefined
                }
                className="h-9 bg-surface"
              />
            </div>
          )}
          <Button onClick={onOpenUpload} size="md" className="shrink-0">
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Upload Meeting</span>
            <span className="sm:hidden">Upload</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void onSignOut()}
            aria-label="Sign out"
            title="Sign out"
            className="shrink-0 lg:hidden"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}

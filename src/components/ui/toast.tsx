import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastInput {
  id?: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  notify: (input: ToastInput) => string;
  success: (title: string, description?: string, opts?: { id?: string; durationMs?: number }) => string;
  error: (title: string, description?: string, opts?: { id?: string; durationMs?: number }) => string;
  info: (title: string, description?: string, opts?: { id?: string; durationMs?: number }) => string;
  warning: (title: string, description?: string, opts?: { id?: string; durationMs?: number }) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const MAX_VISIBLE_TOASTS = 4;
const DEFAULT_TOAST_DURATION_MS = 4200;
const ERROR_TOAST_DURATION_MS = 6000;

function getVariantStyles(variant: ToastVariant) {
  switch (variant) {
    case 'success':
      return {
        container: 'border-[#C6E3D2] bg-[#F5FBF7] text-ink',
        iconWrap: 'bg-[#EAF4EE] text-[#1F6B47] border-[#C6E3D2]',
        Icon: CheckCircle2,
      };
    case 'error':
      return {
        container: 'border-coral-300 bg-[#FFF8F6] text-ink',
        iconWrap: 'bg-coral-50 text-coral-600 border-coral-200',
        Icon: AlertCircle,
      };
    case 'warning':
      return {
        container: 'border-[#F7D7B5] bg-[#FFFBF5] text-ink',
        iconWrap: 'bg-[#FFF3E6] text-[#A45112] border-[#F7D7B5]',
        Icon: AlertTriangle,
      };
    case 'info':
    default:
      return {
        container: 'border-border-strong bg-surface-elevated text-ink',
        iconWrap: 'bg-surface-warm text-coral-600 border-border',
        Icon: Info,
      };
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastsRef = useRef<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const activeTimer = timersRef.current.get(id);
    if (activeTimer !== undefined) {
      window.clearTimeout(activeTimer);
      timersRef.current.delete(id);
    }
    toastsRef.current = toastsRef.current.filter((item) => item.id !== id);
    setToasts(toastsRef.current);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const notify = useCallback(
    (input: ToastInput): string => {
      const variant: ToastVariant = input.variant ?? 'info';
      const resolvedDuration =
        input.durationMs ??
        (variant === 'error' ? ERROR_TOAST_DURATION_MS : DEFAULT_TOAST_DURATION_MS);

      const cleanTitle = input.title.trim();
      const cleanDescription = input.description?.trim() || undefined;
      const requestedId =
        input.id?.trim() ||
        `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const duplicate = toastsRef.current.find(
        (item) =>
          item.id === requestedId ||
          (item.variant === variant &&
            item.title === cleanTitle &&
            item.description === cleanDescription)
      );
      const targetId = duplicate ? duplicate.id : requestedId;

      const nextItem: ToastItem = {
        id: targetId,
        title: cleanTitle,
        description: cleanDescription,
        variant,
        durationMs: resolvedDuration,
      };
      const withoutTarget = toastsRef.current.filter((item) => item.id !== targetId);
      const nextList = [...withoutTarget, nextItem].slice(-MAX_VISIBLE_TOASTS);
      toastsRef.current = nextList;
      setToasts(nextList);

      const existingTimer = timersRef.current.get(targetId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        timersRef.current.delete(targetId);
      }

      if (resolvedDuration > 0) {
        const timerId = window.setTimeout(() => {
          dismiss(targetId);
        }, resolvedDuration);
        timersRef.current.set(targetId, timerId);
      }

      return targetId;
    },
    [dismiss]
  );

  const contextValue = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (title, description, opts) =>
        notify({ title, description, variant: 'success', ...opts }),
      error: (title, description, opts) =>
        notify({ title, description, variant: 'error', ...opts }),
      info: (title, description, opts) =>
        notify({ title, description, variant: 'info', ...opts }),
      warning: (title, description, opts) =>
        notify({ title, description, variant: 'warning', ...opts }),
      dismiss,
    }),
    [dismiss, notify]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5 sm:bottom-6 sm:right-6 print:hidden"
      >
        {toasts.map((item) => {
          const { container, iconWrap, Icon } = getVariantStyles(item.variant);
          return (
            <div
              key={item.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-[0_18px_45px_-15px_rgba(23,27,34,0.2)] backdrop-blur-md transition-all',
                container
              )}
            >
              <span
                className={cn(
                  'mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border',
                  iconWrap
                )}
              >
                <Icon className="h-4 w-4" />
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold leading-snug text-ink sm:text-sm">
                  {item.title}
                </p>
                {item.description && (
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-ink-secondary">
                    {item.description}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-lg p-1 text-ink-muted transition-colors hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  leadingIcon?: React.ReactNode;
  trailingAction?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, leadingIcon, trailingAction, type = 'text', ...props }, ref) => {
    return (
      <div className="relative flex w-full items-center">
        {leadingIcon && (
          <span className="pointer-events-none absolute left-3.5 flex items-center text-ink-muted">
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          type={type}
          className={cn(
            'flex h-10 w-full rounded-xl border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted/80 transition-all duration-150',
            'focus-visible:outline-none focus-visible:border-coral-400 focus-visible:ring-4 focus-visible:ring-coral-500/10',
            'disabled:cursor-not-allowed disabled:opacity-50',
            leadingIcon && 'pl-10',
            trailingAction && 'pr-9',
            className
          )}
          {...props}
        />
        {trailingAction && (
          <div className="absolute right-2 flex items-center">
            {trailingAction}
          </div>
        )}
      </div>
    );
  }
);
Input.displayName = 'Input';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          'flex min-h-[96px] w-full rounded-xl border border-border-strong bg-surface-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/80 transition-all duration-150',
          'focus-visible:outline-none focus-visible:border-coral-400 focus-visible:ring-4 focus-visible:ring-coral-500/10',
          'disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = 'Textarea';

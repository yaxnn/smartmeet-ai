import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-tight transition-colors',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface-warm text-ink-secondary',
        coral: 'border-coral-200/80 bg-coral-50 text-coral-700',
        sage: 'border-[#C6E3D2] bg-[#EAF4EE] text-[#1F6B47]',
        amber: 'border-[#F7D7B5] bg-[#FFF3E6] text-[#A45112]',
        slate: 'border-border bg-canvas text-ink-secondary',
        outline: 'border-border-strong bg-transparent text-ink-secondary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50 active:scale-[0.985]',
  {
    variants: {
      variant: {
        primary:
          'coral-gradient text-white shadow-coral hover:brightness-[1.04] hover:shadow-[0_14px_34px_-10px_rgba(255,90,54,0.52)]',
        dark:
          'bg-ink text-surface-elevated shadow-soft hover:bg-[#242a35]',
        secondary:
          'bg-surface text-ink border border-border-strong shadow-[0_1px_2px_rgba(23,27,34,0.03)] hover:bg-surface-elevated hover:border-ink/20',
        outline:
          'border border-border-strong bg-transparent text-ink hover:bg-surface/80',
        ghost:
          'text-ink-secondary hover:bg-canvas-muted/70 hover:text-ink',
        subtle:
          'bg-coral-50 text-coral-700 border border-coral-200/70 hover:bg-coral-100/80',
      },
      size: {
        sm: 'h-8 px-3 text-xs rounded-lg',
        md: 'h-10 px-4 text-sm',
        lg: 'h-11 px-6 text-sm',
        xl: 'h-12 px-7 text-base rounded-2xl',
        icon: 'h-9 w-9 rounded-xl',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);

Button.displayName = 'Button';

export { buttonVariants };

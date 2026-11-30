import { cn } from '@/lib/utils';

interface AmbientBackdropProps {
  variant?: 'hero' | 'app';
  className?: string;
}

export function AmbientBackdrop({ variant = 'hero', className }: AmbientBackdropProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none fixed inset-0 -z-10 overflow-hidden print:hidden',
        className
      )}
    >
      {/* Base pale grey-blue field */}
      <div className="absolute inset-0 bg-canvas" />

      {/* Organic coral-red & warm orange blurred aura gradients */}
      {variant === 'hero' ? (
        <>
          <div className="absolute -top-32 right-[-6%] h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle_at_center,rgba(255,90,54,0.26)_0%,rgba(255,134,71,0.14)_42%,transparent_72%)] blur-3xl" />
          <div className="absolute top-[22%] left-[-10%] h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle_at_center,rgba(255,152,96,0.22)_0%,rgba(255,90,54,0.08)_48%,transparent_75%)] blur-3xl" />
          <div className="absolute bottom-[-12%] right-[18%] h-[400px] w-[500px] rounded-full bg-[radial-gradient(circle_at_center,rgba(213,224,238,0.85)_0%,transparent_70%)] blur-3xl" />
        </>
      ) : (
        <>
          <div className="absolute -top-40 right-[4%] h-[400px] w-[460px] rounded-full bg-[radial-gradient(circle_at_center,rgba(255,90,54,0.16)_0%,rgba(255,138,76,0.08)_48%,transparent_74%)] blur-3xl" />
          <div className="absolute bottom-[-18%] left-[12%] h-[360px] w-[360px] rounded-full bg-[radial-gradient(circle_at_center,rgba(255,176,130,0.14)_0%,transparent_72%)] blur-3xl" />
        </>
      )}

      {/* Subtle film grain overlay */}
      <div className="bg-grain absolute inset-0 opacity-70 mix-blend-multiply" />
    </div>
  );
}

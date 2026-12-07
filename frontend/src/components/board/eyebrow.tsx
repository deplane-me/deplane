import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

/** A panel's or a figure's label: small mono caps, tracked 1.5, in dim. Never a sentence. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('font-mono text-eyebrow text-dim uppercase', className)}>{children}</span>
  );
}

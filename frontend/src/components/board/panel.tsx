import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { Eyebrow } from './eyebrow.tsx';
import { panelRows } from './rules.ts';

/**
 * Content on the board: solid, a hairline, 14px corners, with an eyebrow head
 * and an optional detail. Never glass, never a shadow. `rows` for a list.
 */
export function Panel({
  eyebrow,
  detail,
  rows = false,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  detail?: ReactNode;
  rows?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const hasHead = eyebrow !== undefined || detail !== undefined;
  return (
    <section
      aria-label={typeof eyebrow === 'string' ? eyebrow : undefined}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-panel text-text',
        className,
      )}
    >
      {hasHead ? (
        <div className="flex items-baseline justify-between gap-md px-lg pt-[18px] pb-2.5">
          <Eyebrow>{eyebrow}</Eyebrow>
          {detail === undefined ? null : <span className="text-note text-dim">{detail}</span>}
        </div>
      ) : null}
      {rows ? (
        <div className={panelRows}>{children}</div>
      ) : (
        <div className={cn('flex flex-col gap-md px-lg pb-lg', !hasHead && 'pt-lg')}>
          {children}
        </div>
      )}
    </section>
  );
}

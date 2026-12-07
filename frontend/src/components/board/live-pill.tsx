import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { type Tone, toneFill, toneHaloSmall } from './tone.ts';

/**
 * Whether the page is getting the server's pushed updates: green "Live",
 * amber "Reconnecting…", red "Offline". In the toolbar, always.
 */
export function LivePill({ tone = 'ok', children }: { tone?: Tone; children?: ReactNode }) {
  return (
    // <output> is a live status region: a change is read out.
    <output className="inline-flex h-8 items-center gap-[7px] rounded-control bg-field px-3 text-note text-text">
      <span
        aria-hidden="true"
        className={cn('size-2 flex-none rounded-pill', toneFill[tone], toneHaloSmall[tone])}
      />
      {children ?? 'Live'}
    </output>
  );
}

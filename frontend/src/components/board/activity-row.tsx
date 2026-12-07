import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { type Tone, toneFill, toneInk } from './tone.ts';

/**
 * A line of what happened: time, a dot in its tone, the sentence, what it
 * cost. `news` colours the sentence in its tone, for the line that matters.
 */
export function ActivityRow({
  time,
  tone = 'neutral',
  children,
  cost,
  news = false,
}: {
  time: string;
  tone?: Tone;
  children: ReactNode;
  cost?: string;
  news?: boolean;
}) {
  return (
    <div className="grid grid-cols-[70px_10px_minmax(0,1fr)_auto] items-center gap-2.5 px-lg py-[9px]">
      <span className="font-mono text-time whitespace-nowrap text-dim">{time}</span>
      <span aria-hidden="true" className={cn('size-2 rounded-pill', toneFill[tone])} />
      <span className={news ? toneInk[tone] : 'text-text'}>{children}</span>
      <span className="font-mono text-time whitespace-nowrap text-dim tabular-nums">
        {cost ?? ''}
      </span>
    </div>
  );
}

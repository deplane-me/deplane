import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { type Tone, toneFill, toneInk } from './tone.ts';

/**
 * A status as a dot and a word in its tone ("IN THE AIR"). `pill` for a row's
 * or header's one status; `dot={false}` where a column of them lines up.
 */
export function StatusTag({
  tone = 'neutral',
  children,
  pill = false,
  dot = true,
}: {
  tone?: Tone;
  children: ReactNode;
  pill?: boolean;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-mono text-tag whitespace-nowrap uppercase',
        toneInk[tone],
        pill && 'rounded-pill bg-raised px-[9px] py-[3px]',
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn('size-[7px] flex-none rounded-pill', toneFill[tone])}
        />
      ) : null}
      {children}
    </span>
  );
}

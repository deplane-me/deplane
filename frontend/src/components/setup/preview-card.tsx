import type { ReactNode } from 'react';

import { ToneDot } from '@/components/board/tone-dot.tsx';
import { cn } from '@/lib/utils.ts';

/** The card's colour: a faint tint and an outline in its tone, amber or red. */
const TONE = {
  late: 'border-amber/45 bg-amber/8',
  broken: 'border-red/45 bg-red/8',
} as const;

/**
 * The one place preview is said (model/setup.ts's PreviewCardView): a dot, a
 * few words, a sentence, maybe a link to the key. Amber for preview flights
 * and a Preview Server; red once real flights stopped for want of a key.
 * Everything else on the page stays as it is for real flights.
 */
export function PreviewCard({
  tone,
  title,
  children,
  className,
}: {
  tone: 'late' | 'broken';
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn('mx-0.5 mb-2.5 rounded-[12px] border p-2.5 text-text', TONE[tone], className)}
    >
      <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold">
        <ToneDot tone={tone} className="size-[7px]" />
        {title}
      </p>
      <p className="m-0 mt-0.5 text-[12px] leading-[16px] text-dim [&_a]:font-semibold [&_a]:text-sky [&_a]:no-underline [&_a:hover]:underline">
        {children}
      </p>
    </section>
  );
}

import { CapGauge } from '@/components/board/cap-gauge.tsx';
import { Eyebrow } from '@/components/board/eyebrow.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { cn } from '@/lib/utils.ts';
import { billingNote, capUses, monthName, spendHeadline } from '@/model/spend.ts';
import { money } from '@/model/text.ts';

import type { SpendUsage } from './query.ts';

/** The month so far, big, against the cap and where it's heading. */
export function MonthSoFar({ usage, now }: { usage: SpendUsage; now: Date }) {
  // The cap's month is UTC's, as the backend counts it.
  const headline = spendHeadline(
    usage.spentUsd,
    usage.caps.monthlyCapUsd,
    usage.projectedMonthUsd,
    now,
    'UTC',
  );
  return (
    <section aria-label="Month so far" className="flex flex-col gap-1.5 px-1 pt-4 pb-1.5">
      <Eyebrow>{monthName(usage.month)} so far</Eyebrow>
      <span className="font-mono text-[48px]/[56px] font-bold tracking-[-1px] text-text tabular-nums">
        {money(usage.spentUsd)}
      </span>
      <p className="m-0 text-dim">
        <span className={cn(headline.overCap && 'text-amber')}>{headline.text}</span> ·{' '}
        {billingNote(usage)}
      </p>
    </section>
  );
}

/** The three caps (any hour, any 24 hours, the month): each one's use and when it frees up. */
export function Caps({ usage, now }: { usage: SpendUsage; now: Date }) {
  return (
    <section aria-label="Caps" className="grid grid-cols-1 gap-md sm:grid-cols-3">
      {capUses(usage, now).map((cap) => (
        <Panel key={cap.label} eyebrow={cap.label}>
          <CapGauge label={cap.text} used={cap.used} cap={cap.cap > 0 ? cap.cap : undefined} />
          <p className="m-0 text-note text-dim">{cap.note}</p>
        </Panel>
      ))}
    </section>
  );
}

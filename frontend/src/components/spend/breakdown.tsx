import { EmptyState } from '@/components/board/empty-state.tsx';
import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { SpendChart } from '@/components/board/spend-chart.tsx';
import { monthName, monthSoFar, spendSeries, spent, stackedDays } from '@/model/spend.ts';
import { capMoney } from '@/model/text.ts';

import type { SpendUsage } from './query.ts';

/** The month's days, stacked by what they paid for, against the day cap. */
export function ByDay({ usage, className }: { usage: SpendUsage; className?: string }) {
  const days = monthSoFar(usage.byDay);
  const series = spendSeries(days);
  // The days are the browser's, whose month can still be the last one.
  const month = monthName(days.at(-1)?.date ?? usage.month);
  return (
    <Panel eyebrow="By day · what it paid for" className={className}>
      {series.length === 0 ? (
        <EmptyState icon="spend">Nothing spent in {month} yet.</EmptyState>
      ) : (
        <SpendChart
          days={stackedDays(days, series)}
          series={series}
          cap={usage.caps.dailyCapUsd > 0 ? usage.caps.dailyCapUsd : undefined}
          capLabel={`DAY CAP ${capMoney(usage.caps.dailyCapUsd)}`}
          label={`Spend per day in ${month}, by what it paid for`}
        />
      )}
    </Panel>
  );
}

/** The month's spend by purpose, most first. */
export function ByPurpose({ usage, className }: { usage: SpendUsage; className?: string }) {
  return (
    <Panel eyebrow="By purpose" className={className} rows>
      {usage.byPurpose.length === 0 ? (
        <EmptyState icon="spend">No calls this month.</EmptyState>
      ) : (
        usage.byPurpose.map((purpose) => (
          <KeyValueRow key={purpose.purpose} label={purpose.label} mono>
            {spent(purpose.spentUsd)} · {purpose.calls} {purpose.calls === 1 ? 'call' : 'calls'}
          </KeyValueRow>
        ))
      )}
    </Panel>
  );
}

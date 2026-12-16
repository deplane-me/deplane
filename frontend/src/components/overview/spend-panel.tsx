import { Link } from '@tanstack/react-router';

import { CapGauge } from '@/components/board/cap-gauge.tsx';
import { DayStrip } from '@/components/board/day-strip.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { monthCapLine, monthName, monthSoFar, spendStrip, stripAxis } from '@/model/spend.ts';
import { capMoney } from '@/model/text.ts';

import { useSpend } from './queries.ts';

/** The month's spend by day against the day cap, and the month's share of its cap. */
export function SpendPanel({ className }: { className?: string }) {
  const usage = useSpend();
  const link = (
    <Link to="/spend" className="text-note text-sky no-underline hover:underline">
      Spend &amp; caps →
    </Link>
  );
  if (usage === undefined) {
    return (
      <Panel className={className} eyebrow="Spend" detail={link}>
        <p className="m-0 text-dim">Reading the month’s spend…</p>
      </Panel>
    );
  }
  const month = monthName(usage.month);
  const days = monthSoFar(usage.byDay);
  const { caps } = usage;
  return (
    <Panel className={className} eyebrow={`Spend · ${month}`} detail={link}>
      <p className="m-0 text-headline">{monthCapLine(usage.spentUsd, caps.monthlyCapUsd)}</p>
      <DayStrip
        days={spendStrip(days)}
        cap={caps.dailyCapUsd > 0 ? caps.dailyCapUsd : undefined}
        capLabel={`DAY CAP ${capMoney(caps.dailyCapUsd)}`}
        height={160}
        axis={stripAxis(days)}
        label={`Spend per day in ${monthName(days.at(-1)?.date ?? usage.month)}`}
      />
      <CapGauge
        label={`${String(usage.calls)} calls this month`}
        used={usage.spentUsd}
        cap={caps.monthlyCapUsd > 0 ? caps.monthlyCapUsd : undefined}
      />
    </Panel>
  );
}

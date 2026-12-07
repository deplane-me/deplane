import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { cn } from '@/lib/utils.ts';
import type { SpendSeries, StackedDay } from '@/model/spend.ts';
import { price } from '@/model/text.ts';

/** The series' fills: greys, most spent the inkiest (colour means status, and spend isn't one). */
const GREYS = [
  'var(--color-text)',
  'var(--color-dim)',
  'var(--color-series-4)',
  'var(--color-faint)',
];

const fillOf = (index: number) => GREYS[index % GREYS.length] ?? 'var(--color-dim)';

const MONO = { fontSize: 10, fontFamily: 'var(--font-mono)' };

function Swatch({ index, className }: { index: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ background: fillOf(index) }}
      className={cn('rounded-[2px]', className)}
    />
  );
}

/** A day's figures, on hover: its total, and each series'. */
function DayTip({
  active,
  payload,
  series,
}: {
  active?: boolean;
  payload?: readonly { payload?: StackedDay }[];
  series: readonly SpendSeries[];
}) {
  const day = payload?.[0]?.payload;
  if (active !== true || day === undefined) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1 rounded-row border border-line bg-panel px-md py-sm text-note shadow-lg">
      <div className="flex justify-between gap-lg font-semibold">
        <span>{day.name}</span>
        <span className="font-mono tabular-nums">{price(day.total)}</span>
      </div>
      {series.map((each, index) => (
        <div key={each.key} className="flex items-center gap-sm text-dim">
          <Swatch index={index} className="size-2" />
          <span className="flex-1">{each.label}</span>
          <span className="font-mono tabular-nums">{price(day.spent[each.key] ?? 0)}</span>
        </div>
      ))}
    </div>
  );
}

function Legend({ series }: { series: readonly SpendSeries[] }) {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-x-3.5 gap-y-1 text-small text-dim">
      {series.map((each, index) => (
        <span key={each.key} className="flex items-center gap-1.5">
          <Swatch index={index} className="size-2.5" />
          {each.label}
        </span>
      ))}
    </div>
  );
}

/** The dashed cap line, its label at the right. */
const capLine = (cap: number, label: string) => (
  <ReferenceLine
    y={cap}
    stroke="var(--color-amber)"
    strokeDasharray="3 4"
    strokeOpacity={0.8}
    label={{ ...MONO, value: label, position: 'insideTopRight', fill: 'var(--color-amber)' }}
  />
);

/** A series' bars, stacked; the top one rounded. */
const bars = (series: readonly SpendSeries[]) =>
  series.map((each, index) => (
    <Bar
      key={each.key}
      dataKey={(day: StackedDay) => day.spent[each.key] ?? 0}
      name={each.label}
      stackId="day"
      fill={fillOf(index)}
      isAnimationActive={false}
      radius={index === series.length - 1 ? [2, 2, 0, 0] : 0}
    />
  ));

/**
 * Spend per day as stacked bars (Recharts): one grey per series (a purpose,
 * or Other), a legend above, a dashed amber cap line, a day's figures on
 * hover. To a screen reader one picture, `label` saying what it shows.
 */
export function SpendChart({
  days,
  series,
  cap,
  capLabel = 'CAP',
  height = 260,
  label = 'Spend per day',
}: {
  days: StackedDay[];
  series: SpendSeries[];
  cap?: number;
  capLabel?: string;
  height?: number;
  label?: string;
}) {
  const most = Math.max(0.0001, cap ?? 0, ...days.map((day) => day.total)) * 1.12;
  return (
    <div className="flex flex-col gap-md">
      {series.length === 0 ? null : <Legend series={series} />}
      {/* One picture to a screen reader, `label` saying what it shows. */}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
      <div role="img" aria-label={label} style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
          <BarChart data={days} accessibilityLayer={false} barCategoryGap="18%">
            <XAxis
              dataKey="name"
              tick={{ ...MONO, fill: 'var(--color-dim)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-line)' }}
              interval="preserveStartEnd"
              minTickGap={28}
            />
            <YAxis hide domain={[0, most]} />
            <Tooltip
              cursor={{ fill: 'var(--color-raised)', opacity: 0.6 }}
              isAnimationActive={false}
              content={<DayTip series={series} />}
            />
            {cap !== undefined && cap > 0 ? capLine(cap, capLabel) : null}
            {bars(series)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

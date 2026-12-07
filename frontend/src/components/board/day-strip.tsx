import { cn } from '@/lib/utils.ts';

import { type DayStripDay, dayStripScale } from './rules.ts';

function CapLine({ at, label }: { at: number; label: string }) {
  return (
    <div
      aria-hidden="true"
      style={{ bottom: at }}
      className="absolute inset-x-0 border-t border-dashed border-amber"
    >
      <span className="absolute right-0 bottom-[3px] font-mono text-axis text-amber">{label}</span>
    </div>
  );
}

function Axis({ ticks }: { ticks: string[] }) {
  return (
    <div aria-hidden="true" className="flex justify-between font-mono text-axis text-dim">
      {ticks.map((tick) => (
        <span key={tick}>{tick}</span>
      ))}
    </div>
  );
}

const barFill = (day: DayStripDay, over: boolean): string => {
  if (day.none === true) {
    return 'bg-raised';
  }
  if (over) {
    return 'bg-amber';
  }
  return day.today === true ? 'bg-text' : 'bg-series-4';
};

/**
 * Thirty days as bars: greys (colour means status), today in ink, a day at or
 * over its cap amber, a day with no data a full raised bar. An optional dashed
 * cap line. `axis` labels the days the chart really reaches.
 */
export function DayStrip({
  days,
  cap,
  capLabel = 'CAP',
  height = 200,
  axis,
  label = 'Daily values',
}: {
  days: DayStripDay[];
  cap?: number;
  capLabel?: string;
  height?: number;
  axis?: string[];
  label?: string;
}) {
  const scale = dayStripScale(days, height, cap);
  return (
    <div className="flex flex-col gap-sm">
      <div
        // One picture to a screen reader, `label` saying what it shows.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label={label}
        style={{ height }}
        className="relative flex items-end gap-1 border-b border-line"
      >
        {scale.capAt === undefined ? null : <CapLine at={scale.capAt} label={capLabel} />}
        {scale.bars.map((bar, index) => (
          <div
            // A day's place in the strip is the day.
            // oxlint-disable-next-line react/no-array-index-key
            key={index}
            title={days[index]?.label}
            style={{ height: bar.height }}
            className={cn(
              'min-w-0.5 flex-1 basis-0 rounded-t-tile',
              barFill(days[index] ?? { value: 0 }, bar.over),
            )}
          />
        ))}
      </div>
      {axis === undefined ? null : <Axis ticks={axis} />}
    </div>
  );
}

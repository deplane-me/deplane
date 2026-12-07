import { Chip } from '@/components/board/chip.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { TimeFigure } from '@/components/board/time-figure.tsx';
import type { End } from '@/model/flight-ends.ts';

/** One end of the flight: its scheduled, estimated and actual times, then its gate, belt and lateness. */
export function FlightEnd({ end }: { end: End }) {
  return (
    <Panel eyebrow={[end.label, end.code, end.day].filter(Boolean).join(' · ')} detail={end.place}>
      <div className="grid grid-cols-3 gap-2.5">
        {end.times.map((time) => (
          <TimeFigure key={time.label} label={time.label} value={time.value} tone={time.tone} />
        ))}
      </div>
      {end.chips.length === 0 ? null : (
        <div className="flex flex-wrap gap-sm">
          {end.chips.map((chip) => (
            <Chip key={chip}>{chip}</Chip>
          ))}
        </div>
      )}
    </Panel>
  );
}

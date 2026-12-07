import { ActivityRow } from '@/components/board/activity-row.tsx';
import { Eyebrow } from '@/components/board/eyebrow.tsx';
import { activityLines } from '@/model/activity.ts';
import { boardTime } from '@/model/text.ts';

import { useActivity, useFlights } from './queries.ts';

/** The latest three things worth telling, under the tracked flights: rows of `Panel rows`. */
export function Lately() {
  const flights = useFlights();
  const activity = useActivity();
  const lines = activity === undefined ? [] : activityLines(activity.latest, flights ?? [], 3);
  if (lines.length === 0) {
    return null;
  }
  return (
    <>
      <div className="px-lg pt-3.5 pb-1">
        <Eyebrow>Lately</Eyebrow>
      </div>
      {lines.map((line) => (
        <ActivityRow
          key={line.id}
          time={boardTime(new Date(line.at))}
          tone={line.tone}
          cost={line.trailing}
        >
          {line.text}
        </ActivityRow>
      ))}
    </>
  );
}

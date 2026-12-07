import { useQuery } from '@tanstack/react-query';

import { flightCalls } from '@/api/flights.ts';
import { useMode } from '@/api/use-mode.ts';
import { ActivityRow } from '@/components/board/activity-row.tsx';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { type ChangeLike, historyLines } from '@/model/flight-history.ts';
import { clockTime } from '@/model/text.ts';

/** The most lines shown; the rest are counted in the head. */
const SHOWN = 40;

/** What happened to the flight, newest first: its changes, and each call with what it cost. */
export function FlightHistory({
  flight,
}: {
  flight: { id: string; changes: readonly ChangeLike[] };
}) {
  const calls = useQuery(flightCalls(useMode(), flight.id)).data?.calls ?? [];
  const lines = historyLines(flight.changes, calls);
  return (
    <Panel
      eyebrow="What happened"
      detail={
        lines.length > SHOWN ? `latest ${String(SHOWN)} of ${String(lines.length)}` : undefined
      }
      rows
      className="flex-[1.6_1_440px]"
    >
      {lines.length === 0 ? (
        <EmptyState icon="activity">Nothing yet: no polls, no changes.</EmptyState>
      ) : (
        lines.slice(0, SHOWN).map((line) => (
          <ActivityRow
            key={line.key}
            time={clockTime(line.at)}
            tone={line.tone}
            cost={line.cost}
            news={line.news}
          >
            {line.text}
          </ActivityRow>
        ))
      )}
    </Panel>
  );
}

import { Panel } from '@/components/board/panel.tsx';
import { StatusTag } from '@/components/board/status-tag.tsx';
import { useNow } from '@/live/hooks.ts';
import { aboutLine, type FlightDetailLike, headerStatus } from '@/model/flight-detail.ts';
import { flightName } from '@/model/flights.ts';

import { FlightMap } from './flight-map.tsx';
import { TrackButton } from './track-button.tsx';

/**
 * The flight's head: its number and route, the status, what flies it, Stop
 * Tracking, and its route on the map with how far along it is.
 */
export function FlightHeader({
  flight,
  from,
  to,
}: {
  flight: FlightDetailLike & { saved: boolean };
  from: string;
  to: string;
}) {
  const now = useNow(30_000);
  const status = headerStatus(flight, now);
  return (
    <Panel
      eyebrow={`${flightName(flight)} · ${from} → ${to}`}
      detail={<TrackButton flight={flight} />}
    >
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <StatusTag tone={status.tone} pill>
          {status.text}
        </StatusTag>
        <p className="m-0 flex items-baseline gap-3.5 font-mono text-hero">
          <span>{from}</span>
          <span aria-hidden="true" className="text-value-words text-dim">
            →
          </span>
          <span>{to}</span>
        </p>
        <p className="m-0 text-dim">{aboutLine(flight)}</p>
      </div>
      <FlightMap flight={flight} from={from} to={to} />
    </Panel>
  );
}

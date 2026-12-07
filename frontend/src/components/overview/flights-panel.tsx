import { Link } from '@tanstack/react-router';

import { EmptyState } from '@/components/board/empty-state.tsx';
import { FlightRow } from '@/components/board/flight-row.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { useNow } from '@/live/hooks.ts';
import { flightName, flightStatus } from '@/model/flights.ts';
import { flightTime } from '@/model/overview.ts';

import { Lately } from './lately.tsx';
import { useFlights } from './queries.ts';

/** An airport's code: IATA, else ICAO. */
const code = (airport: { iata?: string | null; icao: string }) => airport.iata ?? airport.icao;

/** The tracked flights, each a link to its page; nothing tracked says how to. */
function FlightLinks() {
  const now = useNow(60_000);
  const flights = useFlights();
  if (flights === undefined) {
    return <p className="m-0 px-lg py-md text-dim">Reading the tracked flights…</p>;
  }
  if (flights.length === 0) {
    return (
      <EmptyState icon="flights">
        No flights tracked. Save one in Deplane on your iPhone and it’s polled from here.
      </EmptyState>
    );
  }
  return flights.map((flight) => {
    const status = flightStatus(flight, now);
    return (
      <Link
        key={flight.id}
        to="/flights/$id"
        params={{ id: flight.id }}
        className="block text-text no-underline hover:bg-raised"
      >
        <FlightRow
          code={flightName(flight)}
          from={code(flight.origin)}
          to={code(flight.destination)}
          tone={status.tone}
          status={status.text}
          time={flightTime(flight)}
        />
      </Link>
    );
  });
}

/** The tracked flights, and what happened lately. */
export function FlightsPanel({ className }: { className?: string }) {
  return (
    <Panel
      className={className}
      eyebrow="Tracked flights"
      detail={
        <Link to="/flights" className="text-note text-sky no-underline hover:underline">
          All flights →
        </Link>
      }
      rows
    >
      <FlightLinks />
      <Lately />
    </Panel>
  );
}

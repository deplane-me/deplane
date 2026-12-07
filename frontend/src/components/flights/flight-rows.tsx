import { createLink } from '@tanstack/react-router';
import type { ComponentProps } from 'react';

import { FlightRow } from '@/components/board/flight-row.tsx';
import { useNow } from '@/live/hooks.ts';
import { clashingDays, dayOf, type ListedFlightLike, rowTime } from '@/model/flight-list.ts';
import { flightName, flightStatus, nextPollLine } from '@/model/flights.ts';

/** FlightRow with its airports as `leaves` and `arrives`: a router link's `from` and `to` are pages. */
function RowAnchor({
  leaves,
  arrives,
  ...row
}: Omit<ComponentProps<typeof FlightRow>, 'from' | 'to'> & { leaves: string; arrives: string }) {
  return <FlightRow {...row} from={leaves} to={arrives} />;
}

/** A FlightRow as a router link: client-side, preloaded on hover, `?mode=` kept. */
const FlightLink = createLink(RowAnchor);

const codeOf = (place: { iata?: string | null; icao: string } | null | undefined) =>
  place === null || place === undefined ? '—' : (place.iata ?? place.icao);

/**
 * The Flights page's rows, each a link to its flight: its number, route,
 * status, time and next poll. `finished` rows say the day they left instead
 * of a next poll; others say their day only where two would read the same.
 */
export function FlightRows({
  flights,
  finished = false,
}: {
  flights: readonly ListedFlightLike[];
  finished?: boolean;
}) {
  const now = useNow(30_000);
  const days = clashingDays(flights);
  return flights.map((flight) => {
    const status = flightStatus(flight, now);
    return (
      <FlightLink
        key={flight.id}
        to="/flights/$id"
        params={{ id: flight.id }}
        code={flightName(flight)}
        leaves={codeOf(flight.origin)}
        arrives={codeOf(flight.destination)}
        day={finished ? dayOf(flight.localDepartureDate) : days.get(flight.id)}
        tone={status.tone}
        status={status.text}
        time={rowTime(flight)}
        note={finished ? undefined : nextPollLine(flight, now)}
      />
    );
  });
}

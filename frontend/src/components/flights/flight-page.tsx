import type { FlightDetailQuery } from '@/gql/graphql.ts';
import { landsAt, placeCode } from '@/model/flight-detail.ts';
import { arrivalEnd, departureEnd } from '@/model/flight-ends.ts';

import { FlightEnd } from './flight-end.tsx';
import { FlightHeader } from './flight-header.tsx';
import { FlightHistory } from './flight-history.tsx';
import { FlightPolling } from './flight-polling.tsx';

type StoredFlight = NonNullable<FlightDetailQuery['flight']>;

/**
 * A flight's page, as the Flight mock has it: the head with the map, both
 * ends' times and gates side by side (stacked on a phone), then its polling
 * beside what happened to it.
 */
export function FlightPage({ flight }: { flight: StoredFlight }) {
  return (
    <>
      <FlightHeader
        flight={flight}
        from={placeCode(flight.origin)}
        to={placeCode(landsAt(flight))}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-md">
        <FlightEnd end={departureEnd(flight)} />
        <FlightEnd end={arrivalEnd(flight)} />
      </div>
      <div className="flex flex-wrap gap-md">
        <FlightPolling flight={flight} />
        <FlightHistory flight={flight} />
      </div>
    </>
  );
}

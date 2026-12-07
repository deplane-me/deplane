import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';

import { flightDetail } from '@/api/flights.ts';
import { useMode } from '@/api/use-mode.ts';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { FlightPage } from '@/components/flights/flight-page.tsx';
import { flightNameOf } from '@/model/flights.ts';

// One flight (the Flight mock): its status and route on a map, both ends'
// times and gates, its polling and what each poll cost.
export const Route = createFileRoute('/flights/$id')({
  staticData: { title: 'Flight' },
  component: Flight,
});

/** Instead of the flight: still reading it, couldn't, or nothing stored by that id. */
function Missing({ id, children }: { id: string; children: string }) {
  return (
    <Panel eyebrow={flightNameOf(id, [])}>
      <EmptyState icon="flights" action={<Link to="/flights">Back to Flights</Link>}>
        {children}
      </EmptyState>
    </Panel>
  );
}

function Flight() {
  const { id } = Route.useParams();
  const detail = useQuery(flightDetail(useMode(), id));
  const flight = detail.data;
  if (detail.error !== null) {
    return <Missing id={id}>{`Couldn’t read this flight: ${detail.error.message}`}</Missing>;
  }
  if (flight === undefined) {
    return <Missing id={id}>Reading the flight…</Missing>;
  }
  if (flight === null) {
    return (
      <Missing id={id}>
        {`No flight is stored as “${id}”: the link is wrong, or it was tidied away.`}
      </Missing>
    );
  }
  return <FlightPage flight={flight} />;
}

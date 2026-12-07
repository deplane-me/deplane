import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { flightList } from '@/api/flights.ts';
import { useMode } from '@/api/use-mode.ts';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Icon } from '@/components/board/icon.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { FlightRows } from '@/components/flights/flight-rows.tsx';

// Flights: every saved flight still to finish (its status, times and next
// poll), and the finished ones. Flights are found and tracked in the iPhone
// app, not here: the list says so once, at its top.
export const Route = createFileRoute('/flights/')({
  staticData: { title: 'Flights' },
  component: Flights,
});

/** Where flights come from: the iPhone app, the one place they're searched for. */
function AddedOnPhone() {
  return (
    <div className="flex items-center gap-md bg-raised px-lg py-md">
      <span className="grid size-[30px] flex-none place-items-center rounded-row bg-field text-sky">
        <Icon name="phones" size={16} />
      </span>
      <p className="m-0 flex flex-col">
        <span className="font-semibold">Flights are added on your iPhone</span>
        <span className="text-note text-dim">
          Search for a flight in the Deplane app and tap Track. It shows up here.
        </span>
      </p>
    </div>
  );
}

function Tracked() {
  const list = useQuery(flightList(useMode()));
  const tracked = list.data?.flights;
  let body;
  if (list.error !== null) {
    body = <EmptyState>Couldn’t read the flights: {list.error.message}</EmptyState>;
  } else if (tracked === undefined) {
    body = <EmptyState icon="flights">Reading the flights…</EmptyState>;
  } else if (tracked.length === 0) {
    body = (
      <EmptyState icon="phones">
        <span className="mb-1 block text-headline text-text">No flights tracked yet</span>
        Search for a flight in the Deplane app on your iPhone and tap Track. It shows up here, and
        the server keeps it up to date.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <AddedOnPhone />
        <FlightRows flights={tracked} />
      </>
    );
  }
  return (
    <Panel
      eyebrow="Tracked flights"
      detail={tracked === undefined ? undefined : String(tracked.length)}
      rows
    >
      {body}
    </Panel>
  );
}

function Finished() {
  const past = useQuery(flightList(useMode())).data?.past ?? [];
  return past.length === 0 ? null : (
    <Panel eyebrow="Finished" detail={String(past.length)} rows>
      <FlightRows flights={past} finished />
    </Panel>
  );
}

function Flights() {
  return (
    <>
      <Tracked />
      <Finished />
    </>
  );
}

import { useQuery } from '@tanstack/react-query';

import { trackedFlights } from '@/api/shell.ts';
import { useMode } from '@/api/use-mode.ts';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { useServer } from '@/components/overview/queries.ts';
import { useVerdict } from '@/components/overview/status.ts';
import { SidebarPreview } from '@/components/setup/setup-card.tsx';
import { useNow } from '@/live/hooks.ts';
import { flightName, flightStatus, routeText } from '@/model/flights.ts';

import { NavLink, StatusLink } from './links.tsx';

const current = { current: true } as const;

/**
 * The sidebar's top: the app's icon and name over the Overview's verdict in
 * a word, its dot, a link to the Overview. The tooltip has the verdict's
 * sentence, this server's host and its build (where this browser may
 * manage the server). While the flights are made up
 * (or real ones stopped for want of a key) the name and host sit above the
 * preview card instead, the one place that's said (model/setup.ts).
 */
export function SidebarStatusLink() {
  const shown = useVerdict();
  // The build is the admin's (api/viewer.ts): useServer doesn't ask where it'd be refused.
  const image = useServer()?.image;
  const where =
    image === undefined ? globalThis.location.host : `${globalThis.location.host} · ${image}`;
  return (
    <SidebarPreview>
      <StatusLink
        to="/"
        tone={shown.tone}
        title={shown.short ?? shown.title}
        help={`${shown.detail}\n\n${where}`}
      />
    </SidebarPreview>
  );
}

/** Tracked flights, each a link to its page: its tone's dot, its number and route. */
export function TrackedFlightLinks() {
  const now = useNow(60_000);
  const flights = useQuery(trackedFlights(useMode())).data;
  if (flights === undefined) {
    return null;
  }
  if (flights.length === 0) {
    return <p className="m-0 px-2.5 py-1.5 text-note text-dim">None tracked.</p>;
  }
  return flights.map((flight) => (
    <NavLink
      key={flight.id}
      to="/flights/$id"
      params={{ id: flight.id }}
      lead={<ToneDot tone={flightStatus(flight, now).tone} className="mx-[5px]" />}
      label={flightName(flight)}
      code
      detail={routeText(flight)}
      activeProps={current}
    />
  ));
}

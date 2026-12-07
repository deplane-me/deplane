import { createFileRoute } from '@tanstack/react-router';

import { useCanManageServer, useIsMember } from '@/api/viewer.ts';
import { Cards } from '@/components/overview/cards.tsx';
import { FlightsPanel } from '@/components/overview/flights-panel.tsx';
import { Hero } from '@/components/overview/hero.tsx';
import { SpendPanel } from '@/components/overview/spend-panel.tsx';
import { SetupOverview } from '@/components/setup/setup-overview.tsx';

// The Overview (the Main mock): the verdict over the globe, edge to edge,
// the four cards, the month's spend by day, and the tracked
// flights with what happened lately. On a phone the flights come before the
// spend. While the server isn't set up, SetupOverview leads with the setup
// steps (or a reminder, or a Preview Server's own).
export const Route = createFileRoute('/')({
  staticData: { title: 'Overview' },
  component: Overview,
});

function Overview() {
  // The spend and LATELY are the admin's (api/viewer.ts): a Preview Server has neither.
  const admin = useCanManageServer();
  // A member (api/viewer.ts) sees their flights: the cards are the server's, none of which they're told.
  const member = useIsMember();
  return (
    <SetupOverview
      hero={<Hero />}
      cards={member ? null : <Cards />}
      rest={
        <div className="flex flex-wrap items-stretch gap-md">
          {admin === false ? null : (
            <SpendPanel className="order-2 flex-[1.2_1_440px] min-[840px]:order-none" />
          )}
          <FlightsPanel className="flex-[1_1_380px]" />
        </div>
      }
    />
  );
}

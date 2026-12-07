import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod/mini';

import { useCanManageServer } from '@/api/viewer.ts';
import { FeedPanels } from '@/components/activity/feed.tsx';
import { PollingPanel } from '@/components/activity/polling.tsx';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { Segmented } from '@/components/board/segmented.tsx';
import { FEED_FILTERS, type FeedFilter } from '@/model/feed.ts';

// Activity: whether the server is polling (and why not, when it isn't),
// then what it did, day by day: polls and what they found, cap hits,
// pushes, pairing, Settings' changes and key tests, the phone opening the
// app, FlightAware clean-ups. Live, from the audit trail. `?show=` filters it.
const Search = z.object({ show: z.optional(z.enum(FEED_FILTERS)) });

export const Route = createFileRoute('/activity')({
  staticData: { title: 'Activity' },
  validateSearch: Search,
  component: Activity,
});

/** The URL's filter for a choice: none for All. */
const filterOf = (choice: string): FeedFilter | undefined =>
  FEED_FILTERS.find((filter) => filter === choice && filter !== 'All');

function Activity() {
  const { show = 'All' } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  // The audit trail is the admin's (api/viewer.ts): a Preview Server shares none.
  const admin = useCanManageServer();
  if (admin === false) {
    return (
      <Panel>
        <EmptyState icon="activity">This server doesn’t share what it does.</EmptyState>
      </Panel>
    );
  }
  return (
    <>
      <PollingPanel />
      <div className="flex flex-wrap items-center justify-between gap-md">
        <Segmented
          label="Show"
          options={[...FEED_FILTERS]}
          value={show}
          onChange={(next) => {
            void navigate({ search: (before) => ({ ...before, show: filterOf(next) }) });
          }}
        />
        <span className="text-note text-dim">Newest first · live</span>
      </div>
      <FeedPanels show={show} />
    </>
  );
}

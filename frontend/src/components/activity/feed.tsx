import { useQuery } from '@tanstack/react-query';

import { useAuditFeed } from '@/api/audit-feed.ts';
import { trackedFlights } from '@/api/shell.ts';
import { useMode } from '@/api/use-mode.ts';
import { ActivityRow } from '@/components/board/activity-row.tsx';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { useNow } from '@/live/hooks.ts';
import * as feed from '@/model/feed.ts';
import { boardTime } from '@/model/text.ts';

// Activity's feed: what the server did, a panel a day (a day's FlightAware
// clean-ups that found nothing fold into one line): the audit trail's
// latest events of the kinds model/feed.ts has words for, in the page's
// data source. Live: each event recorded is an `audit` change, which reads it
// again.

/** What the server did, newest first, a panel a day. */
export function FeedPanels({ show }: { show: feed.FeedFilter }) {
  const mode = useMode();
  const now = useNow(60_000);
  const events = useAuditFeed(mode, feed.feedKinds(show));
  const flights = useQuery(trackedFlights(mode)).data ?? [];
  if (events.data === undefined) {
    return (
      <Panel>
        <p className="m-0 text-dim">{events.error?.message ?? 'Asking…'}</p>
      </Panel>
    );
  }
  const days = feed.byDay(feed.feedLines(events.data, flights), now);
  if (days.length === 0) {
    return (
      <Panel>
        <EmptyState icon="activity">
          Nothing yet. Polls, pushes, pairing, Settings’ changes and FlightAware clean-ups show here
          as they happen.
        </EmptyState>
      </Panel>
    );
  }
  return days.map((day) => (
    <Panel key={day.day} eyebrow={day.day} rows>
      {day.lines.map((line) => (
        <ActivityRow
          key={line.id}
          time={boardTime(new Date(line.at))}
          tone={line.tone}
          cost={line.trailing}
          news={line.tone === 'late' || line.tone === 'broken'}
        >
          {line.text}
        </ActivityRow>
      ))}
    </Panel>
  ));
}

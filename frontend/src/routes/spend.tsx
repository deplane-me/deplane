import { createFileRoute } from '@tanstack/react-router';

import { useCanManageServer } from '@/api/viewer.ts';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { ByDay, ByPurpose } from '@/components/spend/breakdown.tsx';
import { LatestCalls } from '@/components/spend/latest-calls.tsx';
import { Caps, MonthSoFar } from '@/components/spend/month.tsx';
import { useSpendDetail } from '@/components/spend/query.ts';
import { useNow } from '@/live/hooks.ts';

// The month's spend (the Spend mock): month to date against the cap and
// where it's heading, the three caps' use, the days by what they paid for,
// the month by purpose, and the latest calls. The caps are changed in
// Settings.
export const Route = createFileRoute('/spend')({
  staticData: { title: 'Spend' },
  component: Spend,
});

function Spend() {
  const spend = useSpendDetail();
  const now = useNow(30_000);
  const usage = spend.data;
  // The spend is the admin's (api/viewer.ts): a member, or a Preview Server, has none to see.
  const admin = useCanManageServer();
  if (admin === false) {
    return (
      <Panel>
        <EmptyState icon="spend">This server doesn’t share what it spends.</EmptyState>
      </Panel>
    );
  }
  if (usage === undefined) {
    return (
      <Panel eyebrow="Spend & caps">
        {spend.error === null ? (
          <p className="m-0 text-dim">Reading the month’s spend…</p>
        ) : (
          <EmptyState icon="spend">The spend couldn’t be read: {spend.error.message}</EmptyState>
        )}
      </Panel>
    );
  }
  return (
    <>
      <MonthSoFar usage={usage} now={now} />
      <Caps usage={usage} now={now} />
      <div className="flex flex-wrap items-stretch gap-md">
        <ByDay usage={usage} className="flex-[1.7_1_480px]" />
        <ByPurpose usage={usage} className="flex-[1_1_300px]" />
      </div>
      <LatestCalls usage={usage} now={now} />
    </>
  );
}

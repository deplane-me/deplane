import { useQuery } from '@tanstack/react-query';

import { trackedFlights, usageSummary } from '@/api/shell.ts';
import { useMode } from '@/api/use-mode.ts';
import { useCanManageServer } from '@/api/viewer.ts';
import { Panel } from '@/components/board/panel.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { useNow } from '@/live/hooks.ts';
import { pollingStatus } from '@/model/feed.ts';

/**
 * Whether the server is polling now: the next poll and its flight, or why
 * there's none (nothing tracked, the month's cap spent, no poll planned),
 * from the shell's own queries (the sidebar's), so it costs no request.
 */
export function PollingPanel() {
  const mode = useMode();
  const now = useNow(15_000);
  const flights = useQuery(trackedFlights(mode)).data;
  const usage = useQuery({ ...usageSummary(mode), enabled: useCanManageServer() === true }).data;
  const status = flights === undefined ? null : pollingStatus(flights, usage, now);
  return (
    <Panel eyebrow="Polling" rows>
      <div className="flex items-center gap-2.5 px-lg py-md">
        {status === null ? (
          <span className="text-dim">Asking…</span>
        ) : (
          <>
            <ToneDot tone={status.tone} />
            <span>{status.text}</span>
          </>
        )}
      </div>
    </Panel>
  );
}

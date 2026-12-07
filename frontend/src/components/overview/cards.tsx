import { useCanManageServer } from '@/api/viewer.ts';
import { StatValue } from '@/components/board/stat-value.tsx';
import { useSetup } from '@/components/setup/use-setup.ts';
import { useLive, useNow } from '@/live/hooks.ts';
import { overviewCards } from '@/model/overview.ts';
import { pairedPhones, phoneName } from '@/model/phones.ts';
import { setupCards } from '@/model/setup-copy.ts';

import { useActivity, useDevices, useServer, useUsage } from './queries.ts';

/**
 * The Overview's four cards: the server, the provider's spend, today's
 * polls, the phones; no polls where this browser can't manage the server.
 */
export function Cards() {
  const live = useLive();
  const now = useNow(15_000);
  const server = useServer();
  const usage = useUsage();
  const devices = useDevices();
  const activity = useActivity();
  const setup = useSetup();
  // The polls are the audit trail's, which a server this browser can't manage doesn't share.
  const admin = useCanManageServer();
  const cards = setupCards(
    overviewCards({
      connection: live.status,
      startedAt: server === undefined ? undefined : new Date(server.startedAt),
      host: globalThis.location.host,
      usage,
      today: activity?.dailyActivity.at(-1),
      phones:
        devices === undefined
          ? undefined
          : pairedPhones(devices).map((device) => ({
              name: phoneName(device),
              lastUsedAt: device.lastUsedAt,
            })),
      now,
    }),
    setup,
  ).filter((card) => admin !== false || card.label !== 'Polls today');
  return (
    <section aria-label="At a glance" className="grid grid-cols-2 gap-md xl:grid-cols-4">
      {cards.map((card) => (
        <StatValue
          key={card.label}
          label={card.label}
          tone={card.tone}
          value={card.value}
          words={card.words}
          note={card.note}
        />
      ))}
    </section>
  );
}

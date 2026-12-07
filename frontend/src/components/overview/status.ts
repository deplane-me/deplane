import { useIsMember } from '@/api/viewer.ts';
import { useSetup } from '@/components/setup/use-setup.ts';
import { useLive, useNow } from '@/live/hooks.ts';
import { lastSeen, pairedPhones } from '@/model/phones.ts';
import { type Verdict, verdict } from '@/model/verdict.ts';

import { useActivity, useDevices, useUsage } from './queries.ts';

/**
 * The Overview's verdict, from the connection, the spend, the phones and the
 * trail's latest. The sidebar's status box says the same, in a word.
 */
export function useVerdict(): Verdict {
  const live = useLive();
  const now = useNow(15_000);
  const usage = useUsage();
  const devices = useDevices();
  const activity = useActivity();
  return verdict({
    connection: live.status,
    usage,
    phones: devices === undefined ? undefined : pairedPhones(devices).length,
    lastCall: activity?.lastCall[0],
    lastPoll: activity?.lastPoll[0],
    pushed: activity?.dailyActivity.some((day) => day.pushesSent > 0),
    phoneSeen: devices === undefined ? undefined : lastSeen(devices),
    setup: useSetup(),
    member: useIsMember(),
    now,
  });
}

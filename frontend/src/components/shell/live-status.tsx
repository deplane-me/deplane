import { LivePill } from '@/components/board/live-pill.tsx';
import { useLive, useSecondsUntil } from '@/live/hooks.ts';

const PILLS = {
  live: { tone: 'ok', text: 'Live' },
  connecting: { tone: 'neutral', text: 'Connecting…' },
  reconnecting: { tone: 'late', text: 'Reconnecting…' },
} as const;

/**
 * The toolbar's pill: whether the server's pushes are reaching this page,
 * and only that (preview flights are said in the sidebar's card).
 */
export function LiveStatus() {
  const live = useLive();
  const retryIn = useSecondsUntil('retryAt' in live ? live.retryAt : undefined);
  if (live.status === 'offline') {
    return (
      <LivePill tone="broken">
        {retryIn > 0 ? `Offline · retry in ${String(retryIn)} s` : 'Offline · retrying'}
      </LivePill>
    );
  }
  return <LivePill tone={PILLS[live.status].tone}>{PILLS[live.status].text}</LivePill>;
}

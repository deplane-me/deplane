import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo } from 'react';

import type { Mode } from '@/api/mode.ts';

import { LiveConnection } from './connection.ts';
import { invalidateTopics, LiveContext } from './hooks.ts';

/**
 * Keeps the page's one connection to GET /api/events open, in the data source the
 * URL names (routes/__root.tsx): a `changed` marks its topics' queries stale,
 * a reconnect every query, and TanStack Query refetches what's on screen.
 */
export function LiveProvider({ mode, children }: { mode: Mode; children: ReactNode }) {
  const client = useQueryClient();
  const connection = useMemo(
    () =>
      new LiveConnection({
        mode,
        onChanged: (topics) => void invalidateTopics(client, topics),
        onReconnect: () => void client.invalidateQueries(),
      }),
    [client, mode],
  );
  useEffect(() => {
    connection.start();
    return () => {
      connection.stop();
    };
  }, [connection]);
  return <LiveContext value={connection}>{children}</LiveContext>;
}

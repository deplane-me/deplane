import type { QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';

import type { Topic } from '@/api/keys.ts';

import type { LiveConnection, LiveState } from './connection.ts';

// The live updates, for the app's parts: the page's one LiveConnection
// (started by LiveProvider, live-provider.tsx), and how a `changed` marks
// queries stale. useLive() is its state, for the LivePill and the sidebar.

/** Marks stale the queries a `changed` names (keys starting with a topic: api/keys.ts), or every query. */
export function invalidateTopics(client: QueryClient, topics: Topic[] | null): Promise<void> {
  if (topics === null) {
    return client.invalidateQueries();
  }
  const changed = new Set<unknown>(topics);
  return client.invalidateQueries({ predicate: (query) => changed.has(query.queryKey[0]) });
}

export const LiveContext = createContext<LiveConnection | null>(null);

const CONNECTING: LiveState = { status: 'connecting' };
const connecting = () => CONNECTING;
const none = () => () => {};

/** How the page reaches the server now: live, connecting, reconnecting or offline (with when it retries). */
export function useLive(): LiveState {
  const connection = useContext(LiveContext);
  return useSyncExternalStore(connection?.subscribe ?? none, connection?.getState ?? connecting);
}

/** Whole seconds until `at` (ms since the epoch), ticking each second; 0 once it's passed. */
export function useSecondsUntil(at: number | undefined): number {
  const now = useNow(1000);
  return at === undefined ? 0 : Math.max(0, Math.ceil((at - now.getTime()) / 1000));
}

/** The time now, ticking every `everyMs` (for countdowns and "up 3 d 4 h"). */
export function useNow(everyMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, everyMs);
    return () => {
      clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}

import { createParser } from 'eventsource-parser';
import { z } from 'zod/mini';

import { authorization, refused, storedKey } from '@/api/auth.ts';
import { isTopic, type Topic } from '@/api/keys.ts';
import type { Mode } from '@/api/mode.ts';

// The page's one connection to GET /api/events (backend/src/events/): the
// server says `changed` with the topics after each burst of changes (250 ms
// gathered), and a `: heartbeat` comment every 15 s. Read with fetch and
// eventsource-parser rather than EventSource, which hides comments, so a
// heartbeat that doesn't come is seen: the connection is taken as dropped.
// A dropped connection is tried again after a jittered, growing wait; while
// it's down, nothing says what changed, so when it's back everything is
// read again (`onReconnect`). LiveProvider (live.tsx) wires it to TanStack
// Query and shows its state in the toolbar's LivePill.

/** How the page reaches the server, and when it tries again (ms since the epoch) when it doesn't. */
export type LiveState =
  | { status: 'connecting' }
  | { status: 'live' }
  | { status: 'reconnecting' | 'offline'; retryAt: number };

/** The server's heartbeat is every 15 s; past this with nothing, the connection is dropped. */
export const SILENCE_MS = 20_000;
/** The first retry's wait, doubling each failure to MAX_RETRY_MS, then jittered (±50%). */
export const FIRST_RETRY_MS = 1000;
export const MAX_RETRY_MS = 30_000;
/** Failures in a row before it says Offline rather than Reconnecting. */
const OFFLINE_AFTER = 3;

const Changed = z.object({ topics: z.array(z.string()) });

/** The topics a `changed` event names; null for one that doesn't parse (read everything again). */
export function topicsOf(data: string): Topic[] | null {
  try {
    const parsed = Changed.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data.topics.filter(isTopic) : null;
  } catch {
    return null;
  }
}

/** The wait before retry `failures` (1, 2, …): 1 s, 2 s, 4 s … 30 s, each between half and 1.5 times that. */
export function retryDelay(failures: number, random: () => number = Math.random): number {
  const base = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, failures - 1));
  return Math.round(base * (0.5 + random()));
}

export interface LiveOptions {
  /** The data source to hear about (`?mode=`). */
  mode: Mode;
  /** Something changed: these topics (none known: everything). */
  onChanged: (topics: Topic[] | null) => void;
  /** The connection is back after a drop: everything may have changed. */
  onReconnect: () => void;
  random?: () => number;
}

export class LiveConnection {
  private state: LiveState = { status: 'connecting' };
  private readonly listeners = new Set<() => void>();
  private aborting: AbortController | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private connectedBefore = false;
  private stopped = false;

  private readonly options: LiveOptions;

  constructor(options: LiveOptions) {
    this.options = options;
  }

  /** The state now (useSyncExternalStore's snapshot: the same object until it changes). */
  getState = (): LiveState => this.state;

  /** Told of every change of state, until the returned function is called. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    this.aborting?.abort();
  }

  private set(state: LiveState): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private async connect(): Promise<void> {
    const aborting = new AbortController();
    this.aborting = aborting;
    try {
      // This browser's key, as GraphQL's (api/auth.ts): a 401 is a sign-in to ask for.
      const sent = storedKey();
      const response = await globalThis.fetch(
        `${globalThis.location.origin}/api/events?mode=${this.options.mode}`,
        {
          headers: { Accept: 'text/event-stream', ...authorization(sent) },
          signal: aborting.signal,
          cache: 'no-store',
        },
      );
      if (response.status === 401) {
        refused(sent);
      }
      if (!response.ok || response.body === null) {
        throw new Error(`GET /api/events answered ${String(response.status)}`);
      }
      this.opened();
      const parser = createParser({
        onEvent: (event) => {
          if (event.event === 'changed') {
            this.options.onChanged(topicsOf(event.data));
          }
        },
      });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        // Anything at all, a heartbeat comment among it: the line is up.
        this.heard();
        parser.feed(decoder.decode(value, { stream: true }));
      }
    } catch {
      // Refused, unreachable, or cut off: dropped, as the stream ending is.
    }
    if (this.aborting === aborting) {
      this.dropped();
    }
  }

  private opened(): void {
    this.failures = 0;
    if (this.connectedBefore) {
      this.options.onReconnect();
    }
    this.connectedBefore = true;
    this.set({ status: 'live' });
    this.heard();
  }

  private heard(): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => {
      // No heartbeat: the connection is gone, whatever the socket thinks.
      this.aborting?.abort();
    }, SILENCE_MS);
  }

  private dropped(): void {
    clearTimeout(this.silenceTimer);
    this.aborting = undefined;
    if (this.stopped) {
      return;
    }
    this.failures += 1;
    const wait = retryDelay(this.failures, this.options.random);
    this.set({
      status: this.failures >= OFFLINE_AFTER ? 'offline' : 'reconnecting',
      retryAt: Date.now() + wait,
    });
    this.retryTimer = setTimeout(() => {
      void this.connect();
    }, wait);
  }
}

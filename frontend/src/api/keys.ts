import type { Mode } from './mode.ts';

// The query-key convention (frontend/DESIGN.md, "Data"): every query's key
// starts with the topic whose change makes it stale, then the data source it was
// asked in, then whatever tells it apart:
//
//   ['flights', 'live', 'tracked']    ['usage', 'preview', 'byDay', 31]
//
// GET /api/events says `changed` with the topics (backend/src/events/
// change-feed.ts), and live/connection.ts invalidates every query whose key
// starts with one of them. A query about something no topic covers (the
// server's own info) starts with 'server': refetched only when the
// connection comes back. A query that reads two topics is two queries.

/** What GET /api/events can say changed. */
const TOPICS = ['flights', 'usage', 'phones', 'iroh', 'audit'] as const;
export type Topic = (typeof TOPICS)[number];

/** A query key's first part: a topic, or 'server' for what none covers. */
export type KeyRoot = Topic | 'server';

/** A query's key: [root, mode, ...rest]. */
export const queryKey = <const Rest extends readonly unknown[]>(
  root: KeyRoot,
  mode: Mode,
  ...rest: Rest
) => [root, mode, ...rest] as const;

export const isTopic = (value: unknown): value is Topic =>
  typeof value === 'string' && (TOPICS as readonly string[]).includes(value);

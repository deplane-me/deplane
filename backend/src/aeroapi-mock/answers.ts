import type { MockLog } from './log.js';
import type { MockStore } from './store.js';

// What every AeroAPI endpoint of the mock's answers with: AeroAPI's errors,
// and its lists, in pages.

export interface Context {
  store: MockStore;
  log: MockLog;
  seed: string;
  now: number;
}

export interface Answer {
  status: number;
  body: unknown;
  /** Result sets returned: what AeroAPI bills by. */
  resultSets: number;
  faFlightIds: string[];
}

export type Query = Record<string, string>;

const PAGE = 15;

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  404: 'Not Found',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

/** An error in AeroAPI's shape. */
export function failure(status: number, reason: string, detail: string): Answer {
  return {
    status,
    body: { title: TITLES[status] ?? 'Error', reason, detail, status },
    resultSets: 0,
    faFlightIds: [],
  };
}

export const invalid = (detail: string) => failure(400, 'INVALID_ARGUMENT', detail);

export const isAnswer = (value: unknown): value is Answer =>
  typeof value === 'object' && value !== null && 'status' in value && 'resultSets' in value;

interface Pages<T> {
  page: T[];
  pages: number;
  next: string | null;
}

/** The pages a list is answered in: at most max_pages from the cursor, and a link to the rest. */
export function paged<T>(items: T[], query: Query, path: string): Pages<T> | Answer {
  const maxPages = query.max_pages === undefined ? 1 : Number(query.max_pages);
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    return invalid('max_pages must be a positive integer');
  }
  const offset =
    query.cursor === undefined ? 0 : Number(Buffer.from(query.cursor, 'base64url').toString());
  if (!Number.isInteger(offset) || offset < 0) {
    return invalid('Invalid cursor');
  }
  const page = items.slice(offset, offset + maxPages * PAGE);
  const pages = Math.max(1, Math.ceil(page.length / PAGE));
  const rest = offset + page.length;
  const next =
    rest < items.length
      ? `${path}?${new URLSearchParams({ ...query, cursor: Buffer.from(String(rest)).toString('base64url') }).toString()}`
      : null;
  return { page, pages, next };
}

/** A list's pages in AeroAPI's shape: the link to the rest, how many pages, the items under their name. */
export function listed<T>(pages: Pages<T>, name: string, faFlightIds: string[]): Answer {
  return {
    status: 200,
    body: {
      links: pages.next === null ? null : { next: pages.next },
      num_pages: pages.pages,
      [name]: pages.page,
    },
    resultSets: pages.pages,
    faFlightIds,
  };
}

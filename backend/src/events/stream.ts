import type { DataSource } from '../data-source.js';
import type { ChangeFeed, Topic } from './change-feed.js';

/** How often an idle stream sends a comment, so proxies and clients keep it open. */
export const HEARTBEAT_MS = 15_000;

/** How long a client waits before reconnecting, sent once at the start (`retry:`). */
const RETRY_MS = 2000;

/** The part of a response a stream writes to (Express's, or a test's). */
export interface StreamResponse {
  writeHead: (status: number, headers: Record<string, string>) => unknown;
  write: (chunk: string) => unknown;
  end: () => unknown;
  on: (event: 'close', listener: () => void) => unknown;
}

/** The `changed` event, as the stream writes it. */
const changedEvent = (topics: Topic[]): string =>
  `event: changed\ndata: ${JSON.stringify({ topics })}\n\n`;

/**
 * Serves one text/event-stream response until the client goes or the app
 * stops: a `: connected` comment and the retry first, then `event: changed`
 * with `{"topics":[…]}` for each burst of changes in the data source (ChangeFeed),
 * and a `: heartbeat` comment every HEARTBEAT_MS.
 */
export function serveStream(
  res: StreamResponse,
  feed: ChangeFeed,
  dataSource: DataSource,
  who: { userId?: string; member?: boolean } = {},
  heartbeatMs = HEARTBEAT_MS,
): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    // The socket is the stream's: closed with it, so a stopping server
    // isn't left waiting on an idle keep-alive connection.
    Connection: 'close',
    // nginx (and the like) pass it on as it comes.
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: ${RETRY_MS}\n: connected\n\n`);
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, heartbeatMs);
  let open = true;
  const close = () => {
    if (!open) {
      return;
    }
    open = false;
    clearInterval(heartbeat);
    unsubscribe();
  };
  const unsubscribe = feed.subscribe({
    dataSource,
    ...who,
    changed: (topics) => {
      res.write(changedEvent(topics));
    },
    end: () => {
      close();
      res.end();
    },
  });
  res.on('close', close);
}

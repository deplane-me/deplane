import { ChangeFeed, COALESCE_MS } from './change-feed.js';
import { HEARTBEAT_MS, serveStream, type StreamResponse } from './stream.js';

/** A response that keeps what's written, and can be closed as a client going would. */
function fakeResponse() {
  let onClose: (() => void) | undefined;
  const res = {
    status: 0,
    headers: {} as Record<string, string>,
    text: '',
    ended: false,
    writeHead(status: number, headers: Record<string, string>) {
      res.status = status;
      res.headers = headers;
    },
    write(chunk: string) {
      res.text += chunk;
    },
    end() {
      res.ended = true;
    },
    on(_event: 'close', listener: () => void) {
      onClose = listener;
    },
    close: () => {
      onClose?.();
    },
  } satisfies StreamResponse & Record<string, unknown>;
  return res;
}

describe('an event stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with the retry and a comment, as text/event-stream, not cached', () => {
    const res = fakeResponse();
    serveStream(res, new ChangeFeed(), 'live');
    expect(res.status).toBe(200);
    expect(res.headers['Content-Type']).toBe('text/event-stream; charset=utf-8');
    expect(res.headers['Cache-Control']).toContain('no-cache');
    expect(res.text).toBe('retry: 2000\n: connected\n\n');
  });

  it('sends a heartbeat comment every 15 s', () => {
    const res = fakeResponse();
    serveStream(res, new ChangeFeed(), 'live');
    res.text = '';
    vi.advanceTimersByTime(HEARTBEAT_MS - 1);
    expect(res.text).toBe('');
    vi.advanceTimersByTime(1);
    expect(res.text).toBe(': heartbeat\n\n');
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(res.text).toBe(': heartbeat\n\n: heartbeat\n\n');
  });

  it('sends `changed` with the topics, for its data source only', () => {
    const feed = new ChangeFeed();
    const res = fakeResponse();
    serveStream(res, feed, 'live');
    res.text = '';
    feed.publish('preview', ['flights']);
    feed.publish('live', ['flights', 'audit']);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(res.text).toBe('event: changed\ndata: {"topics":["audit","flights"]}\n\n');
  });

  it('stops when the client goes, and ends when the app stops', () => {
    const feed = new ChangeFeed();
    const going = fakeResponse();
    const staying = fakeResponse();
    serveStream(going, feed, 'live');
    serveStream(staying, feed, 'live');
    going.close();
    going.close();
    expect(feed.size).toBe(1);
    going.text = '';
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(going.text).toBe('');
    feed.close();
    expect(staying.ended).toBe(true);
    expect(feed.size).toBe(0);
    staying.text = '';
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(staying.text).toBe('');
  });
});

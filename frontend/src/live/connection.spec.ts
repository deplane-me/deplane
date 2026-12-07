import { QueryClient } from '@tanstack/react-query';

import {
  FIRST_RETRY_MS,
  LiveConnection,
  type LiveOptions,
  MAX_RETRY_MS,
  retryDelay,
  SILENCE_MS,
  topicsOf,
} from './connection.ts';
import { invalidateTopics } from './hooks.ts';

/** GET /api/events as the server would answer it: a stream the test writes to, or a refusal. */
class FakeServer {
  streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  urls: string[] = [];
  refuse = false;
  private readonly encoder = new TextEncoder();

  fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    this.urls.push(input instanceof Request ? input.url : input.toString());
    if (this.refuse) {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start: (each) => {
        controller = each;
      },
    });
    init?.signal?.addEventListener('abort', () => {
      controller?.error(new DOMException('Aborted', 'AbortError'));
    });
    if (controller !== undefined) {
      this.streams.push(controller);
      controller.enqueue(this.encoder.encode('retry: 2000\n: connected\n\n'));
    }
    return Promise.resolve(
      new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    );
  };

  /** Writes to the newest stream. */
  send(text: string): void {
    this.streams.at(-1)?.enqueue(this.encoder.encode(text));
  }

  /** Ends the newest stream, as a server going away does. */
  end(): void {
    this.streams.at(-1)?.close();
  }
}

function connect(server: FakeServer, options: Partial<LiveOptions> = {}) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
  const changed: (string[] | null)[] = [];
  const reconnects = { count: 0 };
  const live = new LiveConnection({
    mode: 'preview',
    onChanged: (topics) => {
      changed.push(topics);
    },
    onReconnect: () => {
      reconnects.count += 1;
    },
    random: () => 0.5,
    ...options,
  });
  live.start();
  return { live, changed, reconnects };
}

describe('the live updates (GET /api/events)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects in the data source asked for, and says it’s live', async () => {
    const server = new FakeServer();
    const { live } = connect(server);
    expect(live.getState()).toEqual({ status: 'connecting' });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.getState()).toEqual({ status: 'live' });
    expect(server.urls).toEqual([`${location.origin}/api/events?mode=preview`]);
    live.stop();
  });

  it('tells what changed, and everything for a payload it can’t read', async () => {
    const server = new FakeServer();
    const { live, changed } = connect(server);
    await vi.advanceTimersByTimeAsync(0);
    server.send('event: changed\ndata: {"topics":["audit","flights","weather"]}\n\n');
    server.send('event: changed\ndata: {"topics":"flights"}\n\n');
    server.send('event: other\ndata: {}\n\n');
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toEqual([['audit', 'flights'], null]);
    live.stop();
  });

  it('takes a missed heartbeat as a dropped connection, and reconnects', async () => {
    const server = new FakeServer();
    const { live, reconnects } = connect(server);
    await vi.advanceTimersByTimeAsync(0);
    // Heartbeats keep it open.
    for (let beat = 0; beat < 3; beat += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      server.send(': heartbeat\n\n');
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(live.getState().status).toBe('live');
    expect(server.streams).toHaveLength(1);
    // Then silence.
    await vi.advanceTimersByTimeAsync(SILENCE_MS);
    expect(live.getState()).toEqual({
      status: 'reconnecting',
      retryAt: Date.now() + FIRST_RETRY_MS,
    });
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect(live.getState().status).toBe('live');
    expect(server.streams).toHaveLength(2);
    expect(reconnects.count).toBe(1);
    live.stop();
  });

  it('backs off while the server is down, says Offline after a few tries, and reads everything when it’s back', async () => {
    const server = new FakeServer();
    const { live, reconnects } = connect(server);
    await vi.advanceTimersByTimeAsync(0);
    server.refuse = true;
    server.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.getState().status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect(live.getState()).toEqual({ status: 'reconnecting', retryAt: Date.now() + 2000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(live.getState()).toEqual({ status: 'offline', retryAt: Date.now() + 4000 });
    server.refuse = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(live.getState().status).toBe('live');
    expect(reconnects.count).toBe(1);
    live.stop();
  });

  it('counts a refusal (not 200) as a failure', async () => {
    const server = new FakeServer();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 401 }));
    const live = new LiveConnection({
      mode: 'live',
      onChanged: () => {},
      onReconnect: () => {},
      random: () => 0.5,
    });
    live.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.getState().status).toBe('reconnecting');
    live.stop();
    expect(server.streams).toEqual([]);
  });

  it('stops for good when stopped, telling its listeners nothing more', async () => {
    const server = new FakeServer();
    const { live } = connect(server);
    const told = vi.fn<() => void>();
    const unsubscribe = live.subscribe(told);
    await vi.advanceTimersByTimeAsync(0);
    expect(told).toHaveBeenCalledOnce();
    live.stop();
    await vi.advanceTimersByTimeAsync(MAX_RETRY_MS * 2);
    expect(server.streams).toHaveLength(1);
    expect(live.getState().status).toBe('live');
    unsubscribe();
  });

  it('waits longer each failure, up to 30 s, jittered', () => {
    expect(retryDelay(1, () => 0.5)).toBe(1000);
    expect(retryDelay(2, () => 0.5)).toBe(2000);
    expect(retryDelay(4, () => 0.5)).toBe(8000);
    expect(retryDelay(20, () => 0.5)).toBe(MAX_RETRY_MS);
    expect(retryDelay(1, () => 0)).toBe(500);
    expect(retryDelay(1, () => 0.999)).toBe(1499);
  });

  it('reads a `changed` payload with zod', () => {
    expect(topicsOf('{"topics":["usage"]}')).toEqual(['usage']);
    expect(topicsOf('{"topics":[1]}')).toBeNull();
    expect(topicsOf('not json')).toBeNull();
  });
});

describe('a `changed` marks stale the queries of its topics', () => {
  it('by the first part of their keys, or all of them', async () => {
    const client = new QueryClient();
    for (const key of [
      ['flights', 'live', 'tracked'],
      ['usage', 'live', 'summary'],
      ['server', 'live'],
    ]) {
      client.setQueryData(key, 1);
    }
    const stale = () =>
      client
        .getQueryCache()
        .getAll()
        .filter((query) => query.isStale())
        .map((query) => query.queryKey[0]);
    await invalidateTopics(client, ['flights', 'audit']);
    expect(stale()).toEqual(['flights']);
    await invalidateTopics(client, null);
    expect(stale()).toEqual(['flights', 'usage', 'server']);
  });
});

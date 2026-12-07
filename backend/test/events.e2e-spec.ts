import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { ChangeFeed } from '../src/events/change-feed.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber } from './support/queries.js';

/** An open event stream: its text so far, read as far as asked. */
class Stream {
  text = '';
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();

  constructor(readonly response: Response) {
    const body = response.body;
    if (body === null) {
      throw new Error('The response has no body');
    }
    this.reader = body.getReader();
  }

  /** Reads until the text so far matches, or fails after a few seconds. */
  async until(pattern: RegExp): Promise<string> {
    const deadline = Date.now() + 5000;
    while (!pattern.test(this.text)) {
      if (Date.now() > deadline) {
        throw new Error(`No ${String(pattern)} in ${JSON.stringify(this.text)}`);
      }
      const { value, done } = await this.reader.read();
      if (done) {
        throw new Error(`The stream ended: ${JSON.stringify(this.text)}`);
      }
      this.text += this.decoder.decode(value, { stream: true });
    }
    return this.text;
  }

  /** Reads to the end: whether the server ended it. */
  async ended(): Promise<boolean> {
    for (;;) {
      const { done } = await this.reader.read();
      if (done) {
        return true;
      }
    }
  }
}

const Changed = z.object({ topics: z.array(z.string()) });

/** The topics of each `changed` event in a stream's text. */
const changes = (text: string) =>
  [...text.matchAll(/event: changed\ndata: (.*)\n\n/gu)].map(([, data]) =>
    Changed.parse(JSON.parse(data ?? 'null')),
  );

// GET /api/events, over a real socket: Server-Sent Events saying what
// changed, so the Mac app (or any client) reads again without polling.
describe('change events (e2e)', () => {
  let t: TestApp;
  let base: string;
  let aborting: AbortController;

  beforeEach(async () => {
    t = await startApp();
    await t.app.listen(0, '127.0.0.1');
    base = await t.app.getUrl();
    aborting = new AbortController();
  });

  afterEach(async () => {
    aborting.abort();
    await t.close();
  });

  const open = (headers: Record<string, string>) =>
    fetch(`${base}/api/events`, { headers, signal: aborting.signal });
  const stream = async (headers: Record<string, string> = {}) =>
    new Stream(await open({ Authorization: `Bearer ${t.key}`, ...headers }));

  it('refuses a request without a key, and a key without the flights scope', async () => {
    const none = await open({});
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toBe('Bearer');
    expect((await open({ Authorization: 'Bearer sk_nope' })).status).toBe(401);
    const { key } = await t.app.get(ApiKeysService).create({ name: 'admin', scopes: [] });
    expect((await open({ Authorization: `Bearer ${key}` })).status).toBe(403);
  });

  it('refuses a data source that isn’t one', async () => {
    const response = await open({ Authorization: `Bearer ${t.key}`, 'X-Flights-Mode': 'mars' });
    expect(response.status).toBe(400);
  });

  it('says `changed` once a flight is saved, naming what changed', async () => {
    const events = await stream();
    expect(events.response.status).toBe(200);
    expect(events.response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    await events.until(/: connected\n\n/u);
    // The search's provider call (usage), then the save (flights): the trail's events.
    await byNumber(t, 'UA', '60');
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const text = await events.until(/event: changed\ndata: .*"flights".*\n\n/u);
    expect(changes(text).flatMap((each) => each.topics)).toEqual(
      expect.arrayContaining(['audit', 'flights', 'usage']),
    );
  });

  it('keeps a preview stream to the preview’s changes', async () => {
    const events = await stream({ 'X-Flights-Mode': 'preview' });
    await events.until(/: connected\n\n/u);
    await byNumber(t, 'UA', '60');
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    // Long enough for the live burst to have been told, had it been; then
    // the preview's own change, the stream's first.
    await sleep(600);
    t.app.get(ChangeFeed).publish('preview', ['phones']);
    expect(changes(await events.until(/event: changed\ndata: .*\n\n/u))).toEqual([
      { topics: ['phones'] },
    ]);
  });

  // The phone's use (docs/EVENTS-CONTRACT.md): its own key, OPEN_ACCESS off
  // (these tests' default: a keyless request is refused above), its data source.
  it('tells a phone’s key its data source’s saves, removals and polls as `flights`, and not another data source’s', async () => {
    const { key } = await t.app
      .get(ApiKeysService)
      .create({ name: 'Dale’s iPhone', scopes: ['flights'] });
    const phone = { Authorization: `Bearer ${key}` };
    const live = new Stream(await open(phone));
    const preview = new Stream(await open({ ...phone, 'X-Flights-Mode': 'preview' }));
    await live.until(/: connected\n\n/u);
    await preview.until(/: connected\n\n/u);
    const flightsIn = (of: Stream) =>
      changes(of.text).filter((each) => each.topics.includes('flights')).length;
    // A preview save: the preview stream hears it, the live one doesn't.
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight({ ...t, gql: t.preview }, 'UAL2012-KEWR-2026-11-27');
    await preview.until(/event: changed\ndata: .*"flights".*\n\n/u);
    await sleep(600);
    expect(flightsIn(live)).toBe(0);
    // The preview's first save also seeds its sample flights, which a slow
    // machine tells in more than one burst: what matters is that the live
    // save below adds none.
    const previewBefore = flightsIn(preview);
    // A live save, its poll's ingest, and its removal: each a `flights` on the live stream.
    await addFlight(t, 'UAL2012-KEWR-2026-11-27');
    await live.until(/event: changed\ndata: .*"flights".*\n\n/u);
    await sleep(400);
    expect(flightsIn(preview)).toBe(previewBefore);
    t.clock.set('2026-11-27T19:30:00Z');
    expect(await t.poll()).toBeGreaterThan(0);
    await sleep(400);
    await live.until(/(event: changed\ndata: .*"flights".*\n\n[^]*){2}/u);
    await t.gql('mutation { removeFlight(id: "UAL2012-KEWR-2026-11-27") }');
    await live.until(/(event: changed\ndata: .*"flights".*\n\n[^]*){3}/u);
  });

  it('tells a preview stream of the server’s own changes too: the key (`usage`), pairing (`phones`)', async () => {
    const preview = await stream({ 'X-Flights-Mode': 'preview' });
    await preview.until(/: connected\n\n/u);
    await t.gql('mutation { setFlightAwareKey(key: "a-key-of-sixteen-chars") { keySet } }');
    await preview.until(/event: changed\ndata: .*"usage".*\n\n/u);
    await t.gql('mutation { createPairing { code } }');
    await preview.until(/event: changed\ndata: .*"phones".*\n\n/u);
  });

  it('takes the data source from ?mode= for a client that can’t send headers', async () => {
    const response = await fetch(`${base}/api/events?mode=preview`, {
      headers: { Authorization: `Bearer ${t.key}` },
      signal: aborting.signal,
    });
    const events = new Stream(response);
    await events.until(/: connected\n\n/u);
    t.app.get(ChangeFeed).publish('live', ['flights']);
    await sleep(400);
    t.app.get(ChangeFeed).publish('preview', ['usage']);
    expect(changes(await events.until(/event: changed\ndata: .*\n\n/u))).toEqual([
      { topics: ['usage'] },
    ]);
  });

  it('lets the app stop with a stream open, ending it', async () => {
    const events = await stream();
    await events.until(/: connected\n\n/u);
    const closing = t.close();
    // afterEach's close is this one.
    t = { ...t, close: () => closing };
    await closing;
    expect(await events.ended()).toBe(true);
  });
});

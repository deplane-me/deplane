import { createServer, type Server } from 'node:http';

import { RelayClient } from './relay-client.js';

// The relay client against a local server answering what a relay wouldn't:
// its /health as something else, an error, a body that isn't JSON. The
// relay's own answers are push-relay.e2e-spec.ts's.

describe('RelayClient', () => {
  let server: Server;
  let url: string;
  let answer: { status: number; body: string };

  beforeAll(async () => {
    server = createServer((_, response) => {
      response.writeHead(answer.status, { 'content-type': 'application/json' });
      response.end(answer.body);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    url = `http://127.0.0.1:${String(typeof address === 'object' && address !== null ? address.port : 0)}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  });

  const push = {
    token: 'ab'.repeat(32),
    environment: 'production' as const,
    pushType: 'alert' as const,
    topic: 'me.deplane.app',
    priority: 10,
    payload: { aps: {} },
    apnsId: '1b4e28ba-2fa1-4d2b-883f-0016d3cca427',
  };

  it('says a relay that answers HTTP errors, or isn’t a relay, isn’t reachable', async () => {
    const client = new RelayClient(url);
    answer = { status: 500, body: '{}' };
    expect(await client.health('me.deplane.app')).toEqual({
      reachable: false,
      servesTopic: false,
      topics: [],
      version: null,
      rawTokens: null,
      error: 'It answered HTTP 500',
    });
    answer = { status: 200, body: '<html>' };
    expect((await client.health('t')).error).toBe('It answered, but not as a push relay does');
    answer = { status: 200, body: '{"ok":true,"topics":["t"]}' };
    expect(await client.health('t')).toEqual({
      reachable: true,
      servesTopic: true,
      topics: ['t'],
      version: null,
      rawTokens: null,
      error: null,
    });
    answer = { status: 200, body: '{"ok":true,"topics":["t"],"version":"8","rawTokens":false}' };
    expect(await client.health('t')).toMatchObject({ version: '8', rawTokens: false });
  });

  it('reaches nothing when refused, and says why', async () => {
    const client = new RelayClient(url, undefined, 'Not under tests');
    answer = { status: 200, body: '{"ok":true,"status":200}' };
    expect(await client.send(push)).toEqual({
      ok: false,
      status: null,
      reason: 'Not under tests',
      gone: false,
      retry: false,
    });
    expect(await client.health('me.deplane.app')).toMatchObject({
      reachable: false,
      error: 'Not under tests',
    });
  });

  it('reads an answer that isn’t the relay’s by its status', async () => {
    const client = new RelayClient(`${url}/`);
    answer = { status: 502, body: 'Bad Gateway' };
    expect(await client.send(push)).toEqual({
      ok: false,
      status: 502,
      reason: 'The push relay answered HTTP 502',
      gone: false,
      retry: true,
    });
    answer = { status: 400, body: 'nope' };
    expect(await client.send(push)).toMatchObject({ status: 400, retry: false });
    answer = { status: 200, body: '{"ok":true,"status":200,"apnsId":"x"}' };
    expect(await client.send({ ...push, collapseId: null })).toEqual({ ok: true, status: 200 });
  });
});

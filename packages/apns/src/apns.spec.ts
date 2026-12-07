import {
  ApnsClient,
  type ApnsRequest,
  isApple,
  parseKey,
  pushTypeOf,
  shortToken,
  withServer,
} from './apns.js';
import { ApnsStub, KEY_ID, TEAM_ID } from './stub.js';

// The APNs client against the local HTTP/2 stub: the provider token, the
// headers, and what each of APNs' answers means. Never Apple.

const TOKEN = 'ab'.repeat(32);
const push: ApnsRequest = {
  token: TOKEN,
  environment: 'development',
  pushType: 'alert',
  topic: 'me.deplane.app',
  priority: 10,
  collapseId: 'UAL60-KSFO-2026-11-27',
  payload: { aps: { alert: { title: 'Hi', body: 'There' } } },
};

describe('ApnsClient', () => {
  const stub = new ApnsStub();
  let now = new Date('2026-11-27T20:00:00Z');
  let client: ApnsClient;

  beforeAll(async () => {
    await stub.start();
  });

  afterAll(async () => {
    await stub.stop();
  });

  beforeEach(() => {
    stub.reset();
    now = new Date('2026-11-27T20:00:00Z');
    client = new ApnsClient(
      {
        key: stub.key,
        keyId: KEY_ID,
        teamId: TEAM_ID,
        topic: 'me.deplane.app',
        host: stub.url,
      },
      () => now,
    );
  });

  afterEach(() => {
    client.close();
  });

  it('sends with a signed provider token and the push’s headers', async () => {
    expect(await client.send(push)).toEqual({ ok: true, status: 200 });
    expect(stub.pushes).toHaveLength(1);
    expect(stub.pushes[0]).toMatchObject({
      token: TOKEN,
      signed: true,
      headers: {
        'apns-push-type': 'alert',
        'apns-topic': 'me.deplane.app',
        'apns-priority': '10',
        'apns-collapse-id': 'UAL60-KSFO-2026-11-27',
        'content-type': 'application/json',
      },
      body: push.payload,
    });
  });

  it('reuses its provider token for under an hour, then signs a new one', async () => {
    await client.send(push);
    now = new Date(now.getTime() + 49 * 60_000);
    await client.send({ ...push, collapseId: null });
    now = new Date(now.getTime() + 2 * 60_000);
    await client.send(push);
    const tokens = stub.pushes.map((each) => each.headers.authorization);
    expect(tokens[0]).toBe(tokens[1]);
    expect(tokens[2]).not.toBe(tokens[1]);
    expect(stub.pushes[1]?.headers['apns-collapse-id']).toBeUndefined();
    expect(stub.pushes.every((each) => each.signed)).toBe(true);
  });

  it.each([
    [
      { status: 410, reason: 'Unregistered' },
      { gone: true, retry: false },
    ],
    [
      { status: 400, reason: 'BadDeviceToken' },
      { gone: true, retry: false },
    ],
    [
      { status: 400, reason: 'ExpiredToken' },
      { gone: true, retry: false },
    ],
    [
      { status: 429, reason: 'TooManyRequests' },
      { gone: false, retry: true },
    ],
    [
      { status: 503, reason: 'ServiceUnavailable' },
      { gone: false, retry: true },
    ],
    [
      { status: 400, reason: 'BadTopic' },
      { gone: false, retry: false },
    ],
  ])('reads %o as %o', async (answer, meaning) => {
    stub.answer(TOKEN, answer);
    expect(await client.send(push)).toEqual({
      ok: false,
      status: answer.status,
      reason: answer.reason,
      ...meaning,
    });
  });

  it('signs a new provider token when APNs says the old one is stale, and retries', async () => {
    stub.answer(TOKEN, { status: 403, reason: 'ExpiredProviderToken' });
    expect(await client.send(push)).toMatchObject({ ok: false, retry: true, gone: false });
    now = new Date(now.getTime() + 1000);
    expect(await client.send(push)).toEqual({ ok: true, status: 200 });
    const [first, second] = stub.pushes.map((each) => each.headers.authorization);
    expect(second).not.toBe(first);
  });

  it('says there was no answer when it can’t connect, to try again', async () => {
    const nowhere = new ApnsClient(
      { key: stub.key, keyId: KEY_ID, teamId: TEAM_ID, topic: 't', host: 'http://127.0.0.1:9' },
      () => now,
    );
    expect(await nowhere.send(push)).toMatchObject({ ok: false, status: null, retry: true });
    nowhere.close();
  });

  it('never sends to Apple when the caller refuses it (under tests)', async () => {
    const apple = new ApnsClient(
      { key: stub.key, keyId: KEY_ID, teamId: TEAM_ID, topic: 't', refuseApple: true },
      () => now,
    );
    expect(await apple.send(push)).toMatchObject({ ok: false, status: null, retry: false });
    expect(stub.pushes).toEqual([]);
    apple.close();
    expect(isApple('https://api.sandbox.push.apple.com')).toBe(true);
    expect(isApple('https://api.push.apple.com:443')).toBe(true);
    expect(isApple('http://127.0.0.1:4100')).toBe(false);
  });

  it('logs a token as its first 8 characters', () => {
    expect(shortToken(TOKEN)).toBe('abababab…');
  });

  it('reads a key whose newlines a Secret escaped', () => {
    expect(parseKey(stub.key.replaceAll('\n', '\\n')).asymmetricKeyType).toBe('ec');
    expect(client.topic).toBe('me.deplane.app');
  });

  it('records what the stub was sent, by token, and its Live Activity events', async () => {
    const event = { ...push, payload: { aps: { event: 'update' } } };
    await client.send(event);
    expect(stub.to(TOKEN)).toHaveLength(1);
    expect(stub.events(TOKEN)).toEqual(['update']);
    expect(stub.to('cd'.repeat(32))).toEqual([]);
  });

  it('sends a background push, and the stub tells alerts from refreshes', async () => {
    const refresh: ApnsRequest = {
      ...push,
      pushType: 'background',
      priority: 5,
      collapseId: null,
      payload: { aps: { 'content-available': 1 } },
    };
    await client.send(push);
    await client.send(refresh);
    expect(stub.alerts(TOKEN)).toHaveLength(1);
    expect(stub.refreshes(TOKEN)).toEqual([
      expect.objectContaining({
        headers: expect.objectContaining({
          'apns-push-type': 'background',
          'apns-priority': '5',
        }) as unknown,
      }),
    ]);
  });
});

describe('pushTypeOf', () => {
  it.each([
    ['alert', 'alert'],
    ['liveactivity', 'liveactivity'],
    ['background', 'background'],
    ['anything else', 'alert'],
  ])('reads %s as %s', (stored, type) => {
    expect(pushTypeOf(stored)).toBe(type);
  });
});

describe('withServer', () => {
  it('puts the server beside aps, leaving the rest as it was', () => {
    const payload = { aps: { 'content-state': { a: 1 } }, flightId: 'f' };
    expect(withServer(payload, 'srv')).toEqual({ ...payload, server: 'srv' });
    expect(payload).not.toHaveProperty('server');
  });

  it.each([
    ['a string', 'hi'],
    ['null', null],
    ['an array', [1]],
  ])('sends %s as it is', (_, payload) => {
    expect(withServer(payload, 'srv')).toBe(payload);
  });
});

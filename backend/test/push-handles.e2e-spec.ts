import { SERVER_KEY, signingText, verifySignature } from '@deplane/apns';

import { startApp, type TestApp } from './support/app.js';
import { pushStatus, register } from './support/push.js';

// Relay handles end to end (docs/PUSH-CONTRACT.md), PUSH=relay to a
// stand-in for the relay (support/relay-stub.ts): what pushRegistration
// tells the app, the handles stored and sent as they came, every request
// signed with this server's key, and what the relay says is gone dropped.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startRelayStub } = await import('./support/relay-stub.js');
  const started = await startRelayStub();
  // Where phones reach the same relay (pushRegistration.relayUrl).
  process.env.PUSH_RELAY_PUBLIC_URL = 'https://relay.example.com/';
  return started;
});

afterAll(async () => {
  await stub.stop();
});

const REGISTRATION = '{ pushRegistration { tokens topic relayUrl serverKey } }';
// What a relay issues: opaque to the backend, kept and sent as it is.
const HANDLE = `dh1.${'Qk'.repeat(60)}`;
const START_HANDLE = `dh1.${'Rl'.repeat(60)}`;

interface Registration {
  tokens: string;
  topic: string;
  relayUrl: string;
  serverKey: string;
}

const testNotification = (t: TestApp) =>
  t.gql<{ sendTestNotification: boolean }>(
    'mutation($d: ID!) { sendTestNotification(deviceId: $d) }',
    { d: '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d' },
  );

/** The first request the stub took: its body's text and its headers. */
const firstRequest = () => stub.requests[0] ?? { body: '', headers: {} };

describe('relay handles (e2e, PUSH=relay)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const registration = async () =>
    (await t.gql<{ pushRegistration: Registration }>(REGISTRATION)).data.pushRegistration;

  it('tells the app to get handles from the relay phones reach, bound to this server’s key', async () => {
    const first = await registration();
    expect(first).toEqual({
      tokens: 'HANDLE',
      topic: 'me.deplane.app',
      // PUSH_RELAY_PUBLIC_URL, without its trailing slash.
      relayUrl: 'https://relay.example.com',
      serverKey: expect.stringMatching(SERVER_KEY) as unknown,
    });
    // Kept in the database: the same the next time.
    expect((await registration()).serverKey).toBe(first.serverKey);
  });

  it('stores the handles the app registers, and pushes to them signed as this server', async () => {
    const { data } = await register(t.gql, { apnsToken: HANDLE, startToken: START_HANDLE });
    expect(data.registerDevice).toMatchObject({ hasApnsToken: true, hasStartToken: true });
    expect(await testNotification(t)).toEqual({ data: { sendTestNotification: true } });
    // The handle as it is, and no environment: the handle holds its own.
    const [push] = stub.to(HANDLE);
    expect(push).toMatchObject({ handle: HANDLE, pushType: 'alert', topic: 'me.deplane.app' });
    expect(push).not.toHaveProperty('token');
    expect(push).not.toHaveProperty('environment');
    const { body, headers } = firstRequest();
    const key = String(headers['deplane-server']);
    expect(key).toBe((await registration()).serverKey);
    const text = signingText('POST', '/v1/push', Number(headers['deplane-timestamp']), body);
    expect(verifySignature(key, text, String(headers['deplane-signature']))).toBe(true);
  });

  it('signs pushes to raw tokens too, and drops one the relay no longer takes', async () => {
    await register(t.gql);
    stub.refuse(403, 'RawTokensRefused', true);
    expect((await testNotification(t)).errors?.[0]?.message).toBe(
      'Apple’s push service didn’t take it (RawTokensRefused).',
    );
    expect(firstRequest().headers['deplane-signature']).toEqual(expect.any(String));
    // Gone: the app registers again, with a handle.
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
      hasApnsToken: false,
    });
  });

  it('drops a handle the relay says is expired, or another server’s', async () => {
    await register(t.gql, { apnsToken: HANDLE });
    stub.refuse(410, 'HandleExpired', true);
    expect((await testNotification(t)).errors?.[0]?.message).toBe(
      'Apple’s push service didn’t take it (HandleExpired).',
    );
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
      hasApnsToken: false,
    });
  });
});

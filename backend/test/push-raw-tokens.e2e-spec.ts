import { startApp, type TestApp } from './support/app.js';
import { pushStatus, register } from './support/push.js';

// PUSH=apns and tokens (docs/PUSH-CONTRACT.md): a server with the app's own
// key asks for raw tokens, and drops a relay handle, which only a relay can
// open, rather than sending it to Apple. The APNs stub, never Apple.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

describe('tokens with PUSH=apns (e2e, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  it('asks the app for raw tokens', async () => {
    expect(await t.gql('{ pushRegistration { tokens topic relayUrl serverKey } }')).toEqual({
      data: {
        pushRegistration: {
          tokens: 'RAW',
          topic: 'me.deplane.app',
          relayUrl: null,
          serverKey: null,
        },
      },
    });
  });

  it('drops a relay handle it can’t send to, sending Apple nothing', async () => {
    await register(t.gql, { apnsToken: `dh1.${'Qk'.repeat(60)}` });
    const { errors } = await t.gql('mutation($d: ID!) { sendTestNotification(deviceId: $d) }', {
      d: '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d',
    });
    expect(errors?.[0]?.message).toBe(
      'Apple’s push service didn’t take it (A relay handle, but pushes go straight to APNs (PUSH=apns)).',
    );
    expect(stub.pushes).toEqual([]);
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
      hasApnsToken: false,
    });
  });
});

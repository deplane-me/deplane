import { startApp, type TestApp } from './support/app.js';

// With nothing set about pushes (no PUSH, APNS_KEY or PUSH_RELAY_URL), as a
// server started from the README is: pushes go through Deplane's own relay,
// the one the App Store app needs. Under tests it's never reached
// (apns.service.ts), so its health says why.
vi.hoisted(() => {
  delete process.env.PUSH;
  delete process.env.PUSH_RELAY_URL;
  delete process.env.APNS_KEY;
});

describe('pushes with nothing set (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('go through Deplane’s own relay', async () => {
    const { data } = await t.gql<{ pushSettings: unknown }>(
      '{ pushSettings { mode relayUrl ours relay { reachable error } } }',
    );
    expect(data.pushSettings).toEqual({
      mode: 'RELAY',
      relayUrl: 'https://relay.deplane.me',
      ours: true,
      relay: {
        reachable: false,
        error: 'Deplane’s own push relay is never reached under tests and CI',
      },
    });
  });

  it('asks the app for handles from that relay', async () => {
    const { data } = await t.gql<{ pushRegistration: { serverKey: string | null } }>(
      '{ pushRegistration { tokens relayUrl serverKey } }',
    );
    expect(data.pushRegistration).toMatchObject({
      tokens: 'HANDLE',
      relayUrl: 'https://relay.deplane.me',
    });
    expect(data.pushRegistration.serverKey).toEqual(expect.any(String));
  });
});

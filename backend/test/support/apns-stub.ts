import { ApnsStub, KEY_ID, TEAM_ID } from '@deplane/apns/stub';

// The local stand-in for APNs (@deplane/apns/stub, shared with the relay's
// tests), and the app's APNS_* pointed at it.

export { ApnsStub, type StubPush } from '@deplane/apns/stub';

/** A stub started, and the app's APNS_* pointed at it: for a test file's vi.hoisted, before the app loads. */
export async function startApnsStub(): Promise<ApnsStub> {
  const stub = new ApnsStub();
  await stub.start();
  process.env.PUSH = 'apns';
  process.env.APNS_KEY = stub.key;
  process.env.APNS_KEY_ID = KEY_ID;
  process.env.APNS_TEAM_ID = TEAM_ID;
  process.env.APNS_HOST = stub.url;
  return stub;
}

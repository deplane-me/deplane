import request from 'supertest';

import { startApp, type TestApp } from './support/app.js';
import { ALERTS, PHONE, register } from './support/push.js';

// What iOS 1.0 needs that the schema alone doesn't show (docs/api-versioning.md,
// "Deprecated, still answered"); schema.spec.ts checks its documents. Gone when 1.0 is.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const refused = (code: string) => ({
  data: { sendTestNotification: false },
  errors: [{ extensions: { code }, path: ['sendTestNotification'] }],
});

describe('iOS 1.0 (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const sendTest = () =>
    t.gql('mutation($d: ID!) { sendTestNotification(deviceId: $d) }', { d: PHONE });

  it('hears whether its test notification was sent, and why not', async () => {
    expect(await sendTest()).toMatchObject(refused('NOT_FOUND'));
    await register(t.gql);
    expect(await sendTest()).toEqual({ data: { sendTestNotification: true } });
    stub.answer(ALERTS, { status: 410, reason: 'Unregistered' });
    expect(await sendTest()).toMatchObject(refused('PROVIDER_UNAVAILABLE'));
    expect(await sendTest()).toMatchObject(refused('BAD_INPUT'));
  });

  it('reads the build as `version` in the answer to pairing', async () => {
    const { data } = await t.gql<{ createPairing: { code: string } }>(
      'mutation { createPairing { code } }',
    );
    const paired = await request(t.app.getHttpServer())
      .post('/api/pair')
      .send({ code: data.createPairing.code })
      .expect(200);
    expect(paired.body).toHaveProperty('server.version', 'unknown');
  });

  it('reports observedAt as a number of seconds', async () => {
    await register(t.gql);
    const { data, errors } = await t.gql(
      'mutation($d: ID!, $e: [ClientEventInput!]!) { reportClientEvents(deviceId: $d, events: $e) { accepted rejected { reason } } }',
      {
        d: PHONE,
        e: [
          {
            id: '0d9e6c1a-1b2c-4d3e-8f4a-000000000001',
            kind: 'activity_updated',
            at: '2026-11-27T19:59:00Z',
            observedAt: 1_795_809_540,
          },
        ],
      },
    );
    expect(errors).toBeUndefined();
    expect(data).toEqual({ reportClientEvents: { accepted: 1, rejected: [] } });
  });
});

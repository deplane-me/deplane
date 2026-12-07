import { answer, LIMITS, OTHER, push, relayHarness, TOKEN, TOPIC } from '../test/harness.js';
import { TEST_ALERT } from './server.js';

// /v1/test's fixed alert, and the rate limits: per device token (pushes and
// tests apart) and per client address, X-Forwarded-For only when trusted.

const LIMITED = {
  http: 429,
  body: { ok: false, status: 429, reason: 'RateLimited', gone: false, retry: true },
};

const from = (address: string) => ({ 'x-forwarded-for': `203.0.113.9, ${address}` });
const cf = (address: string) => ({ 'cf-connecting-ip': address });

describe('the push relay’s test and limits', () => {
  const h = relayHarness();

  describe('/v1/test', () => {
    it('sends its own fixed alert to the token, to the first topic', async () => {
      const response = await h.post('/v1/test', { token: TOKEN, environment: 'production' });
      expect(await answer(response)).toMatchObject({ http: 200, body: { ok: true, status: 200 } });
      expect(h.stub.pushes).toHaveLength(1);
      expect(h.stub.pushes[0]).toMatchObject({
        token: TOKEN,
        headers: { 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10' },
        body: TEST_ALERT,
      });
      expect(h.lines).toEqual([expect.objectContaining({ msg: 'test', status: 200 })]);
    });

    it('takes no words of the caller’s', async () => {
      const response = await h.post('/v1/test', {
        token: TOKEN,
        environment: 'production',
        payload: { aps: { alert: 'Anything' } },
      });
      expect(await answer(response)).toMatchObject({ http: 400, body: { reason: 'BadRequest' } });
      const bad = await h.post('/v1/test', { token: 'nope', environment: 'production' });
      expect(bad.status).toBe(400);
      expect(h.stub.pushes).toEqual([]);
    });

    it('passes Apple’s answer through', async () => {
      h.stub.answer(TOKEN, { status: 410, reason: 'Unregistered' });
      const response = await h.post('/v1/test', { token: TOKEN, environment: 'development' });
      expect(await answer(response)).toEqual({
        http: 410,
        body: { ok: false, status: 410, reason: 'Unregistered', gone: true, retry: false },
      });
    });
  });

  describe('rate limits', () => {
    it('lets a token have 30 pushes a minute, then refills', async () => {
      for (let i = 0; i < 30; i += 1) {
        expect((await h.post('/v1/push', push())).status).toBe(200);
      }
      expect(await answer(await h.post('/v1/push', push()))).toEqual(LIMITED);
      // Another token isn't held back.
      expect((await h.post('/v1/push', push({ token: OTHER }))).status).toBe(200);
      h.clock += 2000;
      expect((await h.post('/v1/push', push())).status).toBe(200);
      expect((await h.post('/v1/push', push())).status).toBe(429);
      expect(h.stub.to(TOKEN)).toHaveLength(31);
    });

    it('lets a token have 3 tests a minute', async () => {
      const test = { token: TOKEN, environment: 'production' };
      for (let i = 0; i < 3; i += 1) {
        expect((await h.post('/v1/test', test)).status).toBe(200);
      }
      expect(await answer(await h.post('/v1/test', test))).toEqual(LIMITED);
      // Tests don't use up the token's pushes.
      expect((await h.post('/v1/push', push())).status).toBe(200);
      h.clock += 20_000;
      expect((await h.post('/v1/test', test)).status).toBe(200);
    });

    it('lets an address have its share a minute, whatever it sends', async () => {
      await h.start({ limits: { ...LIMITS, perIp: 4 } });
      expect((await h.post('/v1/push', push())).status).toBe(200);
      expect((await h.post('/v1/push', '{')).status).toBe(400);
      const test = await h.post('/v1/test', { token: OTHER, environment: 'production' });
      expect(test.status).toBe(200);
      expect((await h.post('/v1/push', push({ topic: 'com.example.other' }))).status).toBe(403);
      expect(await answer(await h.post('/v1/push', push({ token: OTHER })))).toEqual(LIMITED);
      // /health isn't counted.
      expect((await fetch(`${h.url}/health`)).status).toBe(200);
    });

    it('reads the address from X-Forwarded-For only behind a proxy it trusts', async () => {
      await h.start({ limits: { ...LIMITS, perIp: 1 } });
      expect((await h.post('/v1/push', push(), from('198.51.100.1'))).status).toBe(200);
      // Not trusted: every request is this machine's.
      expect((await h.post('/v1/push', push(), from('198.51.100.2'))).status).toBe(429);

      await h.start({ trustProxy: true, limits: { ...LIMITS, perIp: 1 } });
      expect((await h.post('/v1/push', push(), from('198.51.100.1'))).status).toBe(200);
      expect((await h.post('/v1/push', push(), from('198.51.100.2'))).status).toBe(200);
      expect((await h.post('/v1/push', push(), from('198.51.100.1'))).status).toBe(429);
      // The proxy's hop, not what the client wrote before it.
      const spoofed = { 'x-forwarded-for': '198.51.100.3, 198.51.100.2' };
      expect((await h.post('/v1/push', push(), spoofed)).status).toBe(429);
    });

    it('reads the address from the one header it’s told to, never X-Forwarded-For then', async () => {
      await h.start({
        clientIpHeader: 'cf-connecting-ip',
        limits: { ...LIMITS, perIp: 1 },
      });
      expect((await h.post('/v1/push', push(), cf('198.51.100.1'))).status).toBe(200);
      expect((await h.post('/v1/push', push(), cf('2001:db8::1'))).status).toBe(200);
      expect((await h.post('/v1/push', push(), cf('198.51.100.1'))).status).toBe(429);
      // X-Forwarded-For counts for nothing: the same address, whatever it says.
      expect(
        (await h.post('/v1/push', push(), { ...cf('198.51.100.1'), ...from('198.51.100.9') }))
          .status,
      ).toBe(429);
      // Without the header (or with a list in it), the socket's address: one bucket.
      expect((await h.post('/v1/push', push())).status).toBe(200);
      expect((await h.post('/v1/push', push(), from('198.51.100.7'))).status).toBe(429);
      expect((await h.post('/v1/push', push(), cf('198.51.100.5, 198.51.100.6'))).status).toBe(429);
    });
  });
});

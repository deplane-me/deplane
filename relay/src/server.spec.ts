import { ApnsClient } from '@deplane/apns';
import { KEY_ID, TEAM_ID } from '@deplane/apns/stub';

import { answer, push, relayHarness, TOKEN, TOPIC } from '../test/harness.js';

// The relay over HTTP on this machine, sending to the local APNs stub: what
// it sends, Apple's answers passed through, what it logs, and the 404s.
// refusals.spec.ts has what it refuses, limits.spec.ts /v1/test and the
// rate limits. Never Apple.

/** Apple's refusal, as the relay answers it. */
const no = (status: number, reason: string, gone: boolean, retry: boolean) => ({
  http: status,
  body: { ok: false, status, reason, gone, retry },
});

describe('the push relay', () => {
  const h = relayHarness();

  it('says what it serves at /health, and nothing else', async () => {
    expect(await answer(await fetch(`${h.url}/health`))).toEqual({
      http: 200,
      body: { ok: true, topics: [TOPIC], version: '7-abc1234', rawTokens: true },
    });
  });

  it('sends a push to APNs as given, signed with its key, and says it went', async () => {
    const apnsId = '1b4e28ba-2fa1-4d2b-883f-0016d3cca427';
    expect(await answer(await h.post('/v1/push', push({ apnsId })))).toEqual({
      http: 200,
      body: { ok: true, status: 200, apnsId },
    });
    expect(h.stub.pushes).toEqual([
      {
        token: TOKEN,
        signed: true,
        headers: expect.objectContaining({
          'apns-push-type': 'alert',
          'apns-topic': TOPIC,
          'apns-priority': '10',
          'apns-collapse-id': 'UAL60-KSFO-2026-11-27',
          'apns-id': apnsId,
        }) as unknown,
        body: push().payload,
      },
    ]);
  });

  it('sends a Live Activity to the topic’s Live Activity topic, making up an apns-id', async () => {
    const { body } = await answer(
      await h.post(
        '/v1/push',
        push({
          pushType: 'liveactivity',
          topic: `${TOPIC}.push-type.liveactivity`,
          priority: 5,
          collapseId: null,
          environment: 'production',
          payload: { aps: { event: 'update', 'content-state': {} } },
        }),
      ),
    );
    const headers = h.stub.pushes[0]?.headers;
    expect(headers).toMatchObject({ 'apns-push-type': 'liveactivity', 'apns-priority': '5' });
    expect(headers?.['apns-collapse-id']).toBeUndefined();
    expect(body).toEqual({ ok: true, status: 200, apnsId: headers?.['apns-id'] });
  });

  it('sends a silent background refresh to the bare topic at priority 5, payload untouched', async () => {
    const payload = {
      aps: { 'content-available': 1 },
      server: 'srv-1',
      kind: 'refresh',
      flight: 'f1',
    };
    const { http } = await answer(
      await h.post(
        '/v1/push',
        push({ pushType: 'background', priority: 5, collapseId: null, payload }),
      ),
    );
    expect(http).toBe(200);
    expect(h.stub.pushes).toEqual([
      expect.objectContaining({
        headers: expect.objectContaining({
          'apns-push-type': 'background',
          'apns-topic': TOPIC,
          'apns-priority': '5',
        }) as unknown,
        body: payload,
      }),
    ]);
  });

  it.each([
    ['another app', push({ topic: 'com.example.other' })],
    ['an alert to the Live Activity topic', push({ topic: `${TOPIC}.push-type.liveactivity` })],
    ['a Live Activity to the alert topic', push({ pushType: 'liveactivity' })],
    [
      'a background push to the Live Activity topic',
      push({ pushType: 'background', priority: 5, topic: `${TOPIC}.push-type.liveactivity` }),
    ],
  ])('refuses %s: 403 TopicNotServed, never sent', async (_, body) => {
    expect(await answer(await h.post('/v1/push', body))).toEqual({
      http: 403,
      body: { ok: false, status: 403, reason: 'TopicNotServed', gone: false, retry: false },
    });
    expect(h.stub.pushes).toEqual([]);
  });

  it('serves each of RELAY_TOPICS', async () => {
    await h.start({ topics: [TOPIC, 'com.example.mine'] });
    expect((await h.post('/v1/push', push({ topic: 'com.example.mine' }))).status).toBe(200);
    expect(h.stub.pushes[0]?.headers['apns-topic']).toBe('com.example.mine');
  });

  it('passes Apple’s answers straight through: gone, retry, or neither', async () => {
    h.stub.answer(
      TOKEN,
      { status: 410, reason: 'Unregistered' },
      { status: 400, reason: 'BadDeviceToken' },
      { status: 429, reason: 'TooManyRequests' },
      { status: 503, reason: 'ServiceUnavailable' },
      { status: 400, reason: 'BadCollapseId' },
    );
    const answers = [];
    for (let i = 0; i < 5; i += 1) {
      answers.push(await answer(await h.post('/v1/push', push())));
    }
    expect(answers).toEqual([
      no(410, 'Unregistered', true, false),
      no(400, 'BadDeviceToken', true, false),
      no(429, 'TooManyRequests', false, true),
      no(503, 'ServiceUnavailable', false, true),
      no(400, 'BadCollapseId', false, false),
    ]);
  });

  it('answers 502 when Apple doesn’t answer, to try again', async () => {
    const nowhere = new ApnsClient({
      key: h.stub.key,
      keyId: KEY_ID,
      teamId: TEAM_ID,
      topic: TOPIC,
      host: 'http://127.0.0.1:9',
    });
    await h.start({}, nowhere);
    expect(await answer(await h.post('/v1/push', push()))).toMatchObject({
      http: 502,
      body: { ok: false, status: null, gone: false, retry: true },
    });
    nowhere.close();
  });

  it('answers 500 if sending throws, to try again', async () => {
    await h.start({}, { send: () => Promise.reject(new Error('boom')) });
    expect(await answer(await h.post('/v1/push', push()))).toEqual({
      http: 500,
      body: { ok: false, status: 500, reason: 'InternalError', gone: false, retry: true },
    });
    expect(h.lines).toEqual([{ msg: 'error', error: 'boom' }]);
  });

  it('logs one line a send: the token’s first 8, never the payload', async () => {
    h.stub.answer(TOKEN, { status: 410, reason: 'Unregistered' });
    await h.post('/v1/push', push());
    await h.post('/v1/push', push());
    expect(h.lines).toEqual([
      expect.objectContaining({
        msg: 'push',
        token: 'abababab…',
        topic: TOPIC,
        pushType: 'alert',
        environment: 'development',
        status: 410,
        reason: 'Unregistered',
        ms: expect.any(Number) as unknown,
      }),
      expect.objectContaining({ msg: 'push', status: 200, reason: null }),
    ]);
    expect(JSON.stringify(h.lines)).not.toContain(TOKEN);
    expect(JSON.stringify(h.lines)).not.toContain('Gate C3');
  });

  it.each([
    ['GET', '/'],
    ['GET', '/v1/push'],
    ['POST', '/health'],
    ['POST', '/v1/enroll'],
    ['PUT', '/v1/push'],
    ['DELETE', '/v1/test'],
    ['OPTIONS', '/v1/push'],
    ['GET', '/health/'],
  ])('answers %s %s with a 404 and no CORS', async (method, path) => {
    const response = await fetch(`${h.url}${path}`, {
      method,
      headers: { origin: 'https://example.com' },
    });
    expect(await answer(response)).toEqual({
      http: 404,
      body: { ok: false, status: 404, reason: 'NotFound', gone: false, retry: false },
    });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(h.stub.pushes).toEqual([]);
  });
});

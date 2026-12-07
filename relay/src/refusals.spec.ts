import { answer, push, relayHarness, TOPIC } from '../test/harness.js';

// What the relay refuses before anything reaches APNs: malformed requests
// (400), and what's over its size limits (413). Never retried.

const big = (bytes: number) => ({ aps: { alert: { body: 'x'.repeat(bytes) } } });

describe('the push relay refuses', () => {
  const h = relayHarness();

  it.each([
    ['not JSON', '{"token":'],
    ['an array', '[]'],
    ['a short token', push({ token: 'ab'.repeat(20) })],
    ['a token that isn’t hex', push({ token: 'zz'.repeat(32) })],
    ['a token too long', push({ token: 'ab'.repeat(101) })],
    ['no token', push({ token: undefined })],
    ['another environment', push({ environment: 'staging' })],
    ['another push type', push({ pushType: 'voip' })],
    ['a background push at priority 10', push({ pushType: 'background', priority: 10 })],
    ['no topic', push({ topic: 7 })],
    ['another priority', push({ priority: 1 })],
    ['a collapse id over 64 bytes', push({ collapseId: 'x'.repeat(65) })],
    ['an empty collapse id', push({ collapseId: '' })],
    ['a payload without aps', push({ payload: { hello: 'there' } })],
    ['a payload that’s a string', push({ payload: 'hi' })],
    ['an apns-id that isn’t a UUID', push({ apnsId: 'mine' })],
    ['a field it doesn’t know', push({ title: 'Free text' })],
  ])('%s: 400 BadRequest, saying why', async (_, body) => {
    expect(await answer(await h.post('/v1/push', body))).toEqual({
      http: 400,
      body: {
        ok: false,
        status: 400,
        reason: 'BadRequest',
        gone: false,
        retry: false,
        detail: expect.any(String) as unknown,
      },
    });
    expect(h.stub.pushes).toEqual([]);
  });

  it('anything but JSON', async () => {
    const response = await h.post('/v1/push', JSON.stringify(push()), {
      'content-type': 'text/plain',
    });
    expect(await answer(response)).toMatchObject({ http: 400, body: { reason: 'BadRequest' } });
    const charset = await h.post('/v1/push', push(), {
      'content-type': 'application/json; charset=utf-8',
    });
    expect(charset.status).toBe(200);
  });

  it('a body over 6 KB, and a payload over APNs’ limit for its type', async () => {
    expect(await answer(await h.post('/v1/push', push({ payload: big(7000) })))).toEqual({
      http: 413,
      body: { ok: false, status: 413, reason: 'PayloadTooLarge', gone: false, retry: false },
    });
    // 4.5 KB: past an alert's 4 KB, inside a Live Activity's 5.
    expect((await h.post('/v1/push', push({ payload: big(4500) }))).status).toBe(413);
    const activity = push({
      pushType: 'liveactivity',
      topic: `${TOPIC}.push-type.liveactivity`,
      payload: big(4500),
    });
    expect((await h.post('/v1/push', activity)).status).toBe(200);
    // A background push has an alert's 4 KB.
    const refresh = push({ pushType: 'background', priority: 5, payload: big(4500) });
    expect((await h.post('/v1/push', refresh)).status).toBe(413);
    expect(h.stub.pushes).toHaveLength(1);
  });

  it('a body streamed past 6 KB without a length', async () => {
    const chunk = new TextEncoder().encode(' '.repeat(1024));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 8; i += 1) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    });
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    };
    expect((await fetch(`${h.url}/v1/push`, init)).status).toBe(413);
  });
});

import { serverKeyOf, signedHeaders } from '@deplane/apns';

import {
  answer,
  HANDLE_KEY,
  LIMITS,
  OTHER,
  OTHER_SERVER_SEED,
  push,
  relayHarness,
  SERVER_SEED,
  TOKEN,
  TOPIC,
} from '../test/harness.js';
import { open, seal } from './handles.js';

// Handles and server identity (relay/README.md, "Handles"): the app swaps
// its token for a handle bound to one server; only that server, signing its
// requests, can push to it, until it expires. Raw tokens only with
// ALLOW_RAW_TOKENS. Never Apple: the local stub.

const DAY = 86_400_000;
const SERVER = serverKeyOf(SERVER_SEED).publicKey;
/** The handle in an answer from /v1/handles. */
const handleIn = (body: unknown): string =>
  typeof body === 'object' && body !== null && 'handle' in body && typeof body.handle === 'string'
    ? body.handle
    : '';

/** The handle with one character in the middle changed (the last may hold only padding bits). */
function changed(handle: string): string {
  const at = Math.floor(handle.length / 2);
  const flipped = handle[at] === 'A' ? 'B' : 'A';
  return `${handle.slice(0, at)}${flipped}${handle.slice(at + 1)}`;
}

/** An app's ask for a handle. */
const ASK = { token: TOKEN, environment: 'development', server: SERVER };

/** A push to a handle, as a backend sends it: no token, no environment. */
const toHandle = (handle: string, fields: Record<string, unknown> = {}) => {
  const { token: _token, environment: _environment, ...rest } = push(fields);
  return { ...rest, handle };
};

const failure = (status: number, reason: string, gone: boolean) => ({
  http: status,
  body: expect.objectContaining({ ok: false, status, reason, gone, retry: false }) as unknown,
});

describe('handles', () => {
  const h = relayHarness();

  it('are issued for a token and one server, opaque, and last 60 days', async () => {
    const response = await h.post('/v1/handles', {
      token: TOKEN.toUpperCase(),
      environment: 'production',
      server: SERVER,
    });
    const { http, body } = await answer(response);
    expect(http).toBe(200);
    expect(body).toEqual({
      ok: true,
      status: 200,
      handle: expect.stringMatching(/^dh1\.[A-Za-z0-9_-]+$/u) as unknown,
      expiresAt: new Date(h.clock + 60 * DAY).toISOString(),
    });
    const handle = handleIn(body);
    expect(handle).not.toContain(TOKEN);
    expect(open(handle, [HANDLE_KEY])).toMatchObject({
      token: TOKEN,
      environment: 'production',
      bundleId: TOPIC,
      server: SERVER,
    });
    // Each ask is a new handle.
    expect(await h.handleFor()).not.toBe(await h.handleFor());
    expect(h.lines.at(-1)).toMatchObject({ msg: 'handle', token: `${TOKEN.slice(0, 8)}…` });
    expect(JSON.stringify(h.lines)).not.toContain(TOKEN);
  });

  const ask = (fields: Record<string, unknown>) => h.post('/v1/handles', { ...ASK, ...fields });

  it('are refused for a server key that isn’t one, a topic not served, or a bad token', async () => {
    expect(await answer(await ask({ server: 'mine' }))).toMatchObject(
      failure(400, 'BadRequest', false),
    );
    expect(await answer(await ask({ topic: 'com.example.other' }))).toMatchObject(
      failure(403, 'TopicNotServed', false),
    );
    expect(await answer(await ask({ token: 'zz' }))).toMatchObject(
      failure(400, 'BadRequest', false),
    );
    expect(await answer(await ask({ environment: 'staging' }))).toMatchObject(
      failure(400, 'BadRequest', false),
    );
  });

  it('are issued 20 a minute for one token', async () => {
    const statuses = [];
    for (let i = 0; i < 21; i += 1) {
      statuses.push((await h.post('/v1/handles', ASK)).status);
    }
    expect(statuses).toEqual([...Array.from({ length: 20 }, () => 200), 429]);
    expect((await h.post('/v1/handles', { ...ASK, token: OTHER })).status).toBe(200);
  });

  it('take a push from the server they’re for, to the token inside', async () => {
    const handle = await h.handleFor();
    const apnsId = '1b4e28ba-2fa1-4d2b-883f-0016d3cca427';
    expect(await answer(await h.signedPost('/v1/push', toHandle(handle, { apnsId })))).toEqual({
      http: 200,
      body: { ok: true, status: 200, apnsId },
    });
    expect(h.stub.pushes).toEqual([
      expect.objectContaining({ token: TOKEN, body: push().payload }) as unknown,
    ]);
    expect(h.lines.at(-1)).toMatchObject({ msg: 'push', server: SERVER.slice(0, 8), status: 200 });
  });

  it('take a Live Activity to the app’s Live Activity topic, and a test', async () => {
    const handle = await h.handleFor();
    const activity = toHandle(handle, {
      pushType: 'liveactivity',
      topic: `${TOPIC}.push-type.liveactivity`,
      payload: { aps: { event: 'update', 'content-state': {} } },
    });
    expect((await h.signedPost('/v1/push', activity)).status).toBe(200);
    expect((await h.signedPost('/v1/test', { handle })).status).toBe(200);
    expect(h.stub.pushes.map((each) => each.headers['apns-topic'])).toEqual([
      `${TOPIC}.push-type.liveactivity`,
      TOPIC,
    ]);
  });

  it('refuse a push that isn’t signed, or is signed by another server: gone', async () => {
    const handle = await h.handleFor();
    expect(await answer(await h.post('/v1/push', toHandle(handle)))).toMatchObject(
      failure(401, 'SignatureRequired', false),
    );
    expect(
      await answer(await h.signedPost('/v1/push', toHandle(handle), OTHER_SERVER_SEED)),
    ).toMatchObject(failure(403, 'WrongServer', true));
    expect(
      await answer(await h.signedPost('/v1/test', { handle }, OTHER_SERVER_SEED)),
    ).toMatchObject(failure(403, 'WrongServer', true));
    expect(h.stub.pushes).toEqual([]);
  });

  it('refuse a handle that was changed, or sealed with another key: gone', async () => {
    const handle = await h.handleFor();
    expect(await answer(await h.signedPost('/v1/push', toHandle(changed(handle))))).toMatchObject(
      failure(400, 'BadHandle', true),
    );
    const foreign = seal(
      {
        token: TOKEN,
        environment: 'development',
        bundleId: TOPIC,
        server: SERVER,
        expiresAt: h.clock / 1000 + 100,
      },
      Buffer.alloc(32, 9),
    ).handle;
    expect(await answer(await h.signedPost('/v1/push', toHandle(foreign)))).toMatchObject(
      failure(400, 'BadHandle', true),
    );
  });

  it('expire: then gone, for the app to get a new one', async () => {
    const handle = await h.handleFor();
    h.clock += 61 * DAY;
    expect(await answer(await h.signedPost('/v1/push', toHandle(handle)))).toMatchObject(
      failure(410, 'HandleExpired', true),
    );
  });

  it('still open with the previous key after the key changes', async () => {
    const handle = await h.handleFor();
    await h.start({ handleKeys: [Buffer.alloc(32, 8), HANDLE_KEY] });
    expect((await h.signedPost('/v1/push', toHandle(handle))).status).toBe(200);
    await h.start({ handleKeys: [Buffer.alloc(32, 8)] });
    expect(await answer(await h.signedPost('/v1/push', toHandle(handle)))).toMatchObject(
      failure(400, 'BadHandle', true),
    );
  });

  it('go only to their own app’s topics, and keep their environment', async () => {
    await h.start({ topics: [TOPIC, 'com.example.other'] });
    const handle = await h.handleFor();
    expect(
      await answer(
        await h.signedPost('/v1/push', toHandle(handle, { topic: 'com.example.other' })),
      ),
    ).toMatchObject(failure(403, 'TopicNotServed', false));
    expect(
      await answer(
        await h.signedPost('/v1/push', { ...toHandle(handle), environment: 'production' }),
      ),
    ).toMatchObject(failure(400, 'BadRequest', false));
    expect(
      (await h.signedPost('/v1/push', { ...toHandle(handle), environment: 'development' })).status,
    ).toBe(200);
  });

  it('are refused alongside a token', async () => {
    const handle = await h.handleFor();
    expect(await answer(await h.signedPost('/v1/push', { ...push(), handle }))).toMatchObject(
      failure(400, 'BadRequest', false),
    );
  });
});

describe('server signatures', () => {
  const h = relayHarness();

  it('are refused when one header is missing, stale, wrong, or sent twice', async () => {
    const handle = await h.handleFor();
    const body = JSON.stringify(toHandle(handle));
    const headers = signedHeaders(
      SERVER_SEED,
      { method: 'POST', path: '/v1/push', body },
      h.clock / 1000,
    );
    const { 'deplane-signature': _signature, ...partial } = headers;
    expect(await answer(await h.post('/v1/push', body, partial))).toMatchObject(
      failure(401, 'BadSignature', false),
    );
    const stale = signedHeaders(
      SERVER_SEED,
      { method: 'POST', path: '/v1/push', body },
      h.clock / 1000 - 301,
    );
    expect(await answer(await h.post('/v1/push', body, stale))).toMatchObject(
      failure(401, 'BadSignature', false),
    );
    // Signed for /v1/test, sent to /v1/push.
    const elsewhere = signedHeaders(
      SERVER_SEED,
      { method: 'POST', path: '/v1/test', body },
      h.clock / 1000,
    );
    expect(await answer(await h.post('/v1/push', body, elsewhere))).toMatchObject(
      failure(401, 'BadSignature', false),
    );
    expect((await h.post('/v1/push', body, headers)).status).toBe(200);
    expect(await answer(await h.post('/v1/push', body, headers))).toMatchObject(
      failure(401, 'BadSignature', false),
    );
    expect(h.stub.pushes).toHaveLength(1);
  });

  it('count against each server’s own limit, whatever the address', async () => {
    await h.start({ limits: { ...LIMITS, perServer: 2 } });
    const handle = await h.handleFor();
    // Each a different push (a signature is good once).
    const nth = (n: number) => toHandle(handle, { collapseId: `push-${String(n)}` });
    expect((await h.signedPost('/v1/push', nth(1))).status).toBe(200);
    expect((await h.signedPost('/v1/push', nth(2))).status).toBe(200);
    expect(await answer(await h.signedPost('/v1/push', nth(3)))).toMatchObject({
      http: 429,
      body: { reason: 'RateLimited', retry: true },
    });
    // Another server has its own.
    const theirs = await h.handleFor(OTHER, OTHER_SERVER_SEED);
    expect((await h.signedPost('/v1/push', toHandle(theirs), OTHER_SERVER_SEED)).status).toBe(200);
  });
});

describe('raw tokens, off (the default)', () => {
  const h = relayHarness();

  it('are refused for pushes and tests, signed or not: gone, so the backend drops them', async () => {
    await h.start({ allowRawTokens: false });
    expect(await answer(await h.post('/v1/push', push()))).toMatchObject(
      failure(403, 'RawTokensRefused', true),
    );
    expect(await answer(await h.signedPost('/v1/push', push()))).toMatchObject(
      failure(403, 'RawTokensRefused', true),
    );
    expect(
      await answer(await h.post('/v1/test', { token: TOKEN, environment: 'development' })),
    ).toMatchObject(failure(403, 'RawTokensRefused', true));
    expect(h.stub.pushes).toEqual([]);
    expect(await answer(await fetch(`${h.url}/health`))).toMatchObject({
      body: { ok: true, rawTokens: false },
    });
    // Handles still work.
    expect((await h.signedPost('/v1/push', toHandle(await h.handleFor()))).status).toBe(200);
  });
});

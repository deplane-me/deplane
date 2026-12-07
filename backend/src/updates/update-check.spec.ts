import {
  type CheckState,
  type Fetcher,
  RELEASES_URL,
  releasesBehind,
  UpdateCheck,
  updatesOf,
} from './update-check.js';

const release = (tag: string, published = '2026-12-07T03:17:33Z', extra = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/deplane-me/deplane/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  published_at: published,
  ...extra,
});

/** GitHub's answer as it comes: newest first, the Mac app's among the server's. */
const RELEASES = [
  release('mac-0.2.0-202612202221', '2026-12-20T22:21:00Z'),
  release('v0.3.0-rc.1', '2026-12-19T00:00:00Z', { prerelease: true }),
  release('v0.4.0', '2026-12-18T00:00:00Z', { draft: true }),
  release('v0.2.0', '2026-12-15T00:00:00Z'),
  release('v0.1.1', '2026-12-16T00:00:00Z'),
  release('mac-0.1.0-202612062221', '2026-12-07T03:27:15Z'),
  release('v0.1.0'),
];

/** A fetch that answers each call with the next of `answers`, and keeps what it was asked. */
function fakeFetch(...answers: (Response | Error)[]) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher: Fetcher = (url, init) => {
    // The checker's headers are a plain object.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    asked.push({ url, headers: init.headers as Record<string, string> });
    const answer = answers.shift() ?? new Error('no more answers');
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { fetcher, asked };
}

const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });

const T0 = new Date('2026-12-21T12:00:00Z');
const T1 = new Date('2026-12-21T18:00:00Z');

describe('UpdateCheck', () => {
  it('finds the newest published vX.Y.Z, never the Mac app’s, a draft or a pre-release', async () => {
    const { fetcher, asked } = fakeFetch(json(RELEASES));
    const state = await new UpdateCheck(fetcher, () => T0).check();
    expect(state).toEqual({
      latest: {
        version: '0.2.0',
        url: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0',
        publishedAt: new Date('2026-12-15T00:00:00Z'),
      },
      // The server's published releases only, in GitHub's order.
      versions: ['0.2.0', '0.1.1', '0.1.0'],
      checkedAt: T0,
      triedAt: T0,
      error: null,
    });
    expect(asked).toEqual([
      {
        url: RELEASES_URL,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'deplane-server',
        },
      },
    ]);
  });

  it('asks again with the last ETag, and keeps its answer on a 304', async () => {
    let now = T0;
    const { fetcher, asked } = fakeFetch(
      json(RELEASES, { etag: 'W/"abc"' }),
      new Response(null, { status: 304 }),
    );
    const check = new UpdateCheck(fetcher, () => now);
    const first = await check.check();
    now = T1;
    const second = await check.check();
    expect(asked[1]?.headers['If-None-Match']).toBe('W/"abc"');
    expect(second).toEqual({ ...first, checkedAt: T1, triedAt: T1 });
  });

  it('keeps the last answer that worked when GitHub can’t be reached, and says why', async () => {
    let now = T0;
    const offline = new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND') });
    const { fetcher } = fakeFetch(json(RELEASES), offline);
    const check = new UpdateCheck(fetcher, () => now);
    const first = await check.check();
    now = T1;
    expect(await check.check()).toEqual({
      latest: first.latest,
      versions: first.versions,
      checkedAt: T0,
      triedAt: T1,
      error: 'GitHub couldn’t be reached: getaddrinfo ENOTFOUND.',
    });
  });

  it('says when GitHub’s rate limit is used up, or it answers something else', async () => {
    const limited = new Response('{}', {
      status: 403,
      headers: { 'x-ratelimit-remaining': '0' },
    });
    const { fetcher } = fakeFetch(
      limited,
      new Response('', { status: 429 }),
      new Response('', { status: 502 }),
      json({ message: 'Not Found' }),
    );
    const check = new UpdateCheck(fetcher, () => T0);
    expect((await check.check()).error).toMatch(
      /^GitHub’s rate limit for this address is used up/u,
    );
    expect((await check.check()).error).toMatch(/^GitHub’s rate limit/u);
    expect((await check.check()).error).toBe('GitHub answered 502.');
    expect((await check.check()).error).toBe('GitHub’s answer wasn’t a list of releases.');
    expect(check.state.checkedAt).toBeNull();
  });

  it('says when GitHub didn’t answer in time', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const { fetcher } = fakeFetch(timeout);
    expect((await new UpdateCheck(fetcher).check()).error).toBe('GitHub didn’t answer in time.');
  });

  it('finds none when no server release is out', async () => {
    const { fetcher } = fakeFetch(json([release('mac-0.1.0-202612062221')]));
    expect((await new UpdateCheck(fetcher).check()).latest).toBeNull();
  });
});

describe('updatesOf', () => {
  const latest = {
    version: '0.2.0',
    url: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0',
    publishedAt: null,
  };
  const checked: CheckState = {
    latest,
    versions: ['0.2.0', '0.1.1', '0.1.0'],
    checkedAt: T0,
    triedAt: T0,
    error: null,
  };

  it('is OFF with the check off', () => {
    expect(updatesOf('0.2.0', null)).toEqual({
      status: 'OFF',
      current: '0.2.0',
      latest: null,
      releasesBehind: null,
      checkedAt: null,
      problem: null,
    });
  });

  it('is CHECKING before the first check, UNKNOWN once one has failed with nothing known', () => {
    const none: CheckState = {
      latest: null,
      versions: [],
      checkedAt: null,
      triedAt: null,
      error: null,
    };
    expect(updatesOf('0.2.0', none).status).toBe('CHECKING');
    const failed = { ...none, triedAt: T0, error: 'GitHub answered 502.' };
    expect(updatesOf('0.2.0', failed)).toMatchObject({
      status: 'UNKNOWN',
      problem: 'GitHub answered 502.',
    });
  });

  it('compares this server’s release with the latest', () => {
    expect(updatesOf('0.2.0', checked)).toEqual({
      status: 'UP_TO_DATE',
      current: '0.2.0',
      latest,
      releasesBehind: 0,
      checkedAt: T0,
      problem: null,
    });
    expect(updatesOf('0.1.0', checked)).toMatchObject({ status: 'AVAILABLE', releasesBehind: 2 });
    expect(updatesOf('0.1.1', checked)).toMatchObject({ status: 'AVAILABLE', releasesBehind: 1 });
    // Main before v0.2.0: one release behind once it's out.
    expect(updatesOf('0.2.0-dev', checked)).toMatchObject({
      status: 'AVAILABLE',
      releasesBehind: 1,
    });
    expect(updatesOf('0.2.1-dev', checked)).toMatchObject({ status: 'AHEAD', releasesBehind: 0 });
  });

  it('counts releases behind, never merges: only the published versions newer than this one', () => {
    const versions = ['0.3.0', '0.2.1', '0.2.0', '0.1.0'];
    expect(releasesBehind('0.1.0', versions)).toBe(3);
    expect(releasesBehind('0.2.0', versions)).toBe(2);
    expect(releasesBehind('0.3.0', versions)).toBe(0);
    expect(releasesBehind('0.3.1-dev', versions)).toBe(0);
    expect(releasesBehind('unknown', versions)).toBeNull();
  });

  it('keeps the last answer when a later check fails, saying why', () => {
    const stale = { ...checked, triedAt: T1, error: 'GitHub answered 502.' };
    expect(updatesOf('0.1.0', stale)).toMatchObject({
      status: 'AVAILABLE',
      checkedAt: T0,
      problem: 'GitHub answered 502.',
    });
  });

  it('is UNKNOWN with no release out, or a release of its own it can’t read', () => {
    expect(updatesOf('0.2.0', { ...checked, latest: null })).toMatchObject({
      status: 'UNKNOWN',
      problem: 'No release is out yet.',
    });
    expect(updatesOf('unknown', checked)).toMatchObject({
      status: 'UNKNOWN',
      problem: 'This server’s release (unknown) can’t be compared with 0.2.0.',
    });
  });
});

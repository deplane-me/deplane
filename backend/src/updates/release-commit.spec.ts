import { fakeFetch, json, release, T0, T1 } from './github.fixture.js';
import {
  buildCommitOf,
  isBuildOf,
  releaseToCheck,
  tagCommitOf,
  tagObjectUrl,
  tagRefUrl,
} from './release-commit.js';
import { type CheckState, RELEASES_URL, UpdateCheck, updatesOf } from './update-check.js';

// A build of main made from the commit a release's tag points at: build.yml
// built it before the tag existed, so it reports X.Y.Z-dev, yet it's X.Y.Z.
// The case seen on 2026-12-07: 0.1.1-dev · 217-e04e5f0, with v0.1.1 an
// annotated tag on e04e5f0.

/** The commit v0.1.1 points at, in full, as GitHub answers it. */
const COMMIT = 'e04e5f01e156f36f5c8c7c321146d3eb1fc95714';
/** v0.1.1's tag object (an annotated tag). */
const TAG_OBJECT = '8171e6e9f92e277b89a648d86f484077d8bc28d4';

/** GitHub's answer for a ref or a tag object: what it points at. */
const pointsAt = (type: string, sha: string) => json({ object: { type, sha } });

const V011 = [release('v0.1.1'), release('v0.1.0')];

describe('buildCommitOf, releaseToCheck and isBuildOf', () => {
  it('reads the commit from a build of main only', () => {
    expect(buildCommitOf('217-e04e5f0')).toBe('e04e5f0');
    expect(buildCommitOf('217-E04E5F0')).toBe('e04e5f0');
    expect(buildCommitOf('0.1.1')).toBeNull();
    expect(buildCommitOf('unknown')).toBeNull();
    expect(buildCommitOf('217-xyz')).toBeNull();
  });

  it('needs a tag’s commit only for main’s X.Y.Z-dev once X.Y.Z is out', () => {
    expect(releaseToCheck('0.1.1-dev', '217-e04e5f0', ['0.1.1', '0.1.0'])).toBe('0.1.1');
    // Still once a later release is out: it may be 0.1.1, a release behind.
    expect(releaseToCheck('0.1.1-dev', '217-e04e5f0', ['0.2.0', '0.1.1'])).toBe('0.1.1');
    // Not out yet (ahead of the latest): the versions say so.
    expect(releaseToCheck('0.1.2-dev', '220-abcdef0', ['0.1.1', '0.1.0'])).toBeNull();
    // A release's own build, or a build with no commit to compare.
    expect(releaseToCheck('0.1.1', '0.1.1', ['0.1.1'])).toBeNull();
    expect(releaseToCheck('0.1.1-dev', 'unknown', ['0.1.1'])).toBeNull();
    expect(releaseToCheck('unknown', '217-e04e5f0', ['0.1.1'])).toBeNull();
  });

  it('matches the build’s abbreviated sha against the full one', () => {
    expect(isBuildOf('217-e04e5f0', COMMIT)).toBe(true);
    expect(isBuildOf('216-0e4021b', COMMIT)).toBe(false);
    expect(isBuildOf('217-e04e5f0', null)).toBe(false);
    expect(isBuildOf('0.1.1', COMMIT)).toBe(false);
  });
});

describe('tagCommitOf', () => {
  it('reads a lightweight tag’s commit from its ref: one request', async () => {
    const { fetcher, asked } = fakeFetch(pointsAt('commit', COMMIT.toUpperCase()));
    expect(await tagCommitOf(fetcher, 'v0.1.1')).toBe(COMMIT);
    expect(asked.map((a) => a.url)).toEqual([tagRefUrl('v0.1.1')]);
    expect(asked[0]?.headers['User-Agent']).toBe('deplane-server');
  });

  it('follows an annotated tag to its commit: two requests', async () => {
    const { fetcher, asked } = fakeFetch(pointsAt('tag', TAG_OBJECT), pointsAt('commit', COMMIT));
    expect(await tagCommitOf(fetcher, 'v0.1.1')).toBe(COMMIT);
    expect(asked.map((a) => a.url)).toEqual([
      'https://api.github.com/repos/deplane-me/deplane/git/ref/tags/v0.1.1',
      `https://api.github.com/repos/deplane-me/deplane/git/tags/${TAG_OBJECT}`,
    ]);
    expect(tagObjectUrl(TAG_OBJECT)).toBe(asked[1]?.url);
  });

  it('fails with GitHub’s refusal, or a tag that isn’t on a commit', async () => {
    await expect(
      tagCommitOf(fakeFetch(new Response('', { status: 404 })).fetcher, 'v9.9.9'),
    ).rejects.toThrow('GitHub answered 404.');
    await expect(
      tagCommitOf(fakeFetch(pointsAt('tree', COMMIT)).fetcher, 'v0.1.1'),
    ).rejects.toThrow('v0.1.1 points at a tree, not a commit.');
    await expect(
      tagCommitOf(fakeFetch(json({ message: 'odd' })).fetcher, 'v0.1.1'),
    ).rejects.toThrow('GitHub’s answer wasn’t a git object.');
  });
});

describe('UpdateCheck for a build of a release’s commit', () => {
  const own = { release: '0.1.1-dev', build: '217-e04e5f0' };

  it('looks up the tag’s commit once, and keeps it through 304s', async () => {
    let now = T0;
    const { fetcher, asked } = fakeFetch(
      json(V011, { etag: 'W/"abc"' }),
      pointsAt('tag', TAG_OBJECT),
      pointsAt('commit', COMMIT),
      new Response(null, { status: 304 }),
    );
    const check = new UpdateCheck(fetcher, () => now, own);
    const first = await check.check();
    expect(first).toMatchObject({ tagCommit: { version: '0.1.1', commit: COMMIT }, error: null });
    expect(updatesOf(own.release, first, own.build)).toMatchObject({
      status: 'UP_TO_DATE',
      latest: { version: '0.1.1' },
      releasesBehind: 0,
      problem: null,
    });
    now = T1;
    const second = await check.check();
    // The 304 only: a pushed tag never moves, so its commit isn't asked again.
    expect(asked.map((a) => a.url)).toEqual([
      RELEASES_URL,
      tagRefUrl('v0.1.1'),
      tagObjectUrl(TAG_OBJECT),
      RELEASES_URL,
    ]);
    expect(second).toMatchObject({
      tagCommit: { version: '0.1.1', commit: COMMIT },
      checkedAt: T1,
    });
    expect(updatesOf(own.release, second, own.build).status).toBe('UP_TO_DATE');
  });

  it('doesn’t ask for a tag when the versions say it all', async () => {
    for (const ours of [
      { release: '0.1.2-dev', build: '220-abcdef0' },
      { release: '0.1.1', build: '0.1.1' },
      { release: '0.1.1-dev', build: 'unknown' },
    ]) {
      const { fetcher, asked } = fakeFetch(json(V011));
      const state = await new UpdateCheck(fetcher, () => T0, ours).check();
      expect(asked).toHaveLength(1);
      expect(state.tagCommit).toBeNull();
    }
  });

  it('is a release behind when built from another commit than the tag’s', async () => {
    const other = { release: '0.1.1-dev', build: '216-0e4021b' };
    const { fetcher } = fakeFetch(json(V011), pointsAt('commit', COMMIT));
    const state = await new UpdateCheck(fetcher, () => T0, other).check();
    expect(updatesOf(other.release, state, other.build)).toMatchObject({
      status: 'AVAILABLE',
      releasesBehind: 1,
    });
  });

  it('says it couldn’t tell when the tag can’t be looked up, and asks again next time', async () => {
    const { fetcher, asked } = fakeFetch(
      json(V011, { etag: 'W/"abc"' }),
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
      new Response(null, { status: 304 }),
      pointsAt('commit', COMMIT),
    );
    const check = new UpdateCheck(fetcher, () => T0, own);
    const failed = await check.check();
    expect(failed.error).toMatch(
      /^Couldn’t find the commit v0\.1\.1 was released from: GitHub’s rate limit/u,
    );
    expect(updatesOf(own.release, failed, own.build)).toMatchObject({
      status: 'UNKNOWN',
      latest: { version: '0.1.1' },
      problem: failed.error,
    });
    const later = await check.check();
    expect(asked).toHaveLength(4);
    expect(later).toMatchObject({ tagCommit: { version: '0.1.1', commit: COMMIT }, error: null });
    expect(updatesOf(own.release, later, own.build).status).toBe('UP_TO_DATE');
  });

  it('says why when the tag lookup can’t reach GitHub', async () => {
    const { fetcher } = fakeFetch(json(V011), new TypeError('fetch failed'));
    const state = await new UpdateCheck(fetcher, () => T0, own).check();
    expect(state.error).toBe(
      'Couldn’t find the commit v0.1.1 was released from: GitHub couldn’t be reached: fetch failed.',
    );
  });

  it('counts as its release once a newer one is out: one release behind, not two', async () => {
    const { fetcher, asked } = fakeFetch(
      json(V011),
      pointsAt('commit', COMMIT),
      json([release('v0.1.2'), ...V011]),
    );
    const check = new UpdateCheck(fetcher, () => T0, own);
    await check.check();
    const state = await check.check();
    // v0.1.1's commit, kept: not asked again.
    expect(asked).toHaveLength(3);
    expect(state.tagCommit).toEqual({ version: '0.1.1', commit: COMMIT });
    expect(updatesOf(own.release, state, own.build)).toMatchObject({
      status: 'AVAILABLE',
      current: '0.1.1-dev',
      latest: { version: '0.1.2' },
      releasesBehind: 1,
    });
  });

  it('after a restart with a newer release out, still asks for its own release’s tag', async () => {
    const { fetcher, asked } = fakeFetch(
      json([release('v0.2.0'), ...V011]),
      pointsAt('commit', COMMIT),
    );
    const state = await new UpdateCheck(fetcher, () => T0, own).check();
    expect(asked.map((a) => a.url)).toEqual([RELEASES_URL, tagRefUrl('v0.1.1')]);
    expect(updatesOf(own.release, state, own.build)).toMatchObject({
      status: 'AVAILABLE',
      releasesBehind: 1,
    });
  });

  it('without a lookup on record, says it couldn’t tell rather than guess', () => {
    const state: CheckState = {
      latest: { version: '0.1.1', url: '', publishedAt: null },
      versions: ['0.1.1'],
      tagCommit: null,
      checkedAt: T0,
      triedAt: T0,
      error: null,
    };
    expect(updatesOf('0.1.1-dev', state, '217-e04e5f0')).toMatchObject({
      status: 'UNKNOWN',
      problem: 'Couldn’t tell whether this build (217-e04e5f0) is 0.1.1’s commit.',
    });
  });
});

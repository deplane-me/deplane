import { releaseOf } from '../src/server/api-version.js';
import type { Fetcher } from '../src/updates/update-check.js';
import { UpdatesService } from '../src/updates/updates.service.js';
import { startApp, type TestApp } from './support/app.js';

// serverInfo.updates: whether a newer release is out, from GitHub's list of
// releases (updates/update-check.ts). Under tests GitHub is never asked: the
// timer doesn't run, and a check here is handed a fetch of its own.
// update-check.spec.ts and versions.spec.ts have the rules.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.UPDATE_CHECK = 'on';
  process.env.RELEASE = '0.2.1-dev';
});

const UPDATES =
  '{ serverInfo { release updates { status current latest { version url publishedAt } releasesBehind checkedAt problem } } }';

interface Answer {
  serverInfo: {
    release: string;
    updates: {
      status: string;
      current: string;
      latest: { version: string; url: string; publishedAt: string | null } | null;
      releasesBehind: number | null;
      checkedAt: string | null;
      problem: string | null;
    };
  };
}

const github =
  (...tags: string[]): Fetcher =>
  () =>
    Promise.resolve(
      Response.json(
        tags.map((tag) => ({
          tag_name: tag,
          html_url: `https://github.com/deplane-me/deplane/releases/tag/${tag}`,
          draft: false,
          prerelease: false,
          published_at: '2026-12-07T03:17:33Z',
        })),
      ),
    );

const offline: Fetcher = () => Promise.reject(new TypeError('fetch failed'));

describe('serverInfo.updates (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const ask = async () => {
    const { data, errors } = await t.gql<Answer>(UPDATES);
    expect(errors).toBeUndefined();
    return data.serverInfo;
  };

  it('is CHECKING until a check has finished, with the release it runs', async () => {
    expect(releaseOf()).toBe('0.2.1-dev');
    expect(await ask()).toEqual({
      release: '0.2.1-dev',
      updates: {
        status: 'CHECKING',
        current: '0.2.1-dev',
        latest: null,
        releasesBehind: null,
        checkedAt: null,
        problem: null,
      },
    });
  });

  it('says a build of main is ahead of the latest release, never the Mac app’s', async () => {
    await t.app.get(UpdatesService).check(github('mac-0.2.0-202612062221', 'v0.2.0', 'v0.1.0'));
    const { checkedAt, ...updates } = (await ask()).updates;
    expect(checkedAt).toMatch(/^\d{4}-\d\d-\d\dT/u);
    expect(updates).toEqual({
      status: 'AHEAD',
      current: '0.2.1-dev',
      latest: {
        version: '0.2.0',
        url: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0',
        publishedAt: '2026-12-07T03:17:33Z',
      },
      releasesBehind: 0,
      problem: null,
    });
  });

  it('says a newer release is available, and how many releases behind it is', async () => {
    await t.app.get(UpdatesService).check(github('v0.4.0', 'v0.3.0', 'v0.2.0'));
    expect((await ask()).updates).toMatchObject({
      status: 'AVAILABLE',
      latest: { version: '0.4.0' },
      releasesBehind: 2,
    });
  });

  it('says it couldn’t check when GitHub can’t be reached, and keeps what it knew', async () => {
    const service = t.app.get(UpdatesService);
    await service.check(offline);
    expect((await ask()).updates).toMatchObject({
      status: 'UNKNOWN',
      latest: null,
      problem: 'GitHub couldn’t be reached: fetch failed.',
    });
    await service.check(github('v0.2.0'));
    await service.check(offline);
    expect((await ask()).updates).toMatchObject({
      status: 'AHEAD',
      latest: { version: '0.2.0' },
      problem: 'GitHub couldn’t be reached: fetch failed.',
    });
  });
});

import type { Fetcher } from '../src/updates/github.js';
import { UpdatesService } from '../src/updates/updates.service.js';
import { startApp, type TestApp } from './support/app.js';

// serverInfo.updates for a build of main made from the commit a release's
// tag points at: built before the tag existed, it reports 0.1.1-dev, but
// it's 0.1.1 (update-check.ts, releaseToCheck). As on 2026-12-07:
// "0.1.1-dev · 217-e04e5f0" with v0.1.1 an annotated tag on e04e5f0.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.UPDATE_CHECK = 'on';
  process.env.RELEASE = '0.1.1-dev';
  process.env.IMAGE = '217-e04e5f0';
});

const COMMIT = 'e04e5f01e156f36f5c8c7c321146d3eb1fc95714';
const TAG_OBJECT = '8171e6e9f92e277b89a648d86f484077d8bc28d4';
const REPO = 'https://api.github.com/repos/deplane-me/deplane';

/** GitHub, by URL: the releases, v0.1.1's ref (annotated) and its tag object. */
function github(tagged: string): { fetcher: Fetcher; asked: string[] } {
  const asked: string[] = [];
  const fetcher: Fetcher = (url) => {
    asked.push(url);
    if (url.startsWith(`${REPO}/releases`)) {
      return Promise.resolve(
        Response.json(
          ['v0.1.1', 'v0.1.0'].map((tag) => ({
            tag_name: tag,
            html_url: `https://github.com/deplane-me/deplane/releases/tag/${tag}`,
            published_at: '2026-12-07T20:40:00Z',
          })),
        ),
      );
    }
    if (url === `${REPO}/git/ref/tags/v0.1.1`) {
      return Promise.resolve(Response.json({ object: { type: 'tag', sha: TAG_OBJECT } }));
    }
    if (url === `${REPO}/git/tags/${TAG_OBJECT}`) {
      return Promise.resolve(Response.json({ object: { type: 'commit', sha: tagged } }));
    }
    return Promise.resolve(new Response('', { status: 404 }));
  };
  return { fetcher, asked };
}

const UPDATES = '{ serverInfo { release updates { status current releasesBehind problem } } }';

interface Answer {
  serverInfo: {
    release: string;
    updates: {
      status: string;
      current: string;
      releasesBehind: number | null;
      problem: string | null;
    };
  };
}

describe('serverInfo.updates for a build of a release’s commit (e2e)', () => {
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

  it('is up to date when built from the commit v0.1.1 points at', async () => {
    const { fetcher, asked } = github(COMMIT);
    await t.app.get(UpdatesService).check(fetcher);
    expect(asked).toEqual([
      `${REPO}/releases?per_page=100`,
      `${REPO}/git/ref/tags/v0.1.1`,
      `${REPO}/git/tags/${TAG_OBJECT}`,
    ]);
    expect(await ask()).toEqual({
      release: '0.1.1-dev',
      updates: { status: 'UP_TO_DATE', current: '0.1.1-dev', releasesBehind: 0, problem: null },
    });
  });

  it('is a release behind when v0.1.1 points at another commit', async () => {
    await t.app
      .get(UpdatesService)
      .check(github('0e4021b0000000000000000000000000000000000').fetcher);
    expect((await ask()).updates).toMatchObject({ status: 'AVAILABLE', releasesBehind: 1 });
  });
});

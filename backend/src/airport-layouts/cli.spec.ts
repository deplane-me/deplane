import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { runLayoutsCommand } from './cli.js';
import type { Fetcher } from './overpass.js';

// `cli layouts check`, on the made-up layout: what it prints, and that under
// tests the real fetch never reaches Overpass.

const STUB = 'http://127.0.0.1:9/api/interpreter';
const answers: Fetcher = () => Promise.resolve(Response.json(OVERPASS_FIXTURE));
const failing: Fetcher = () => Promise.resolve(new Response('busy', { status: 504 }));

/** The command's output, as one string, and its exit code. */
async function run(args: string[], fetcher?: Fetcher, url = STUB) {
  const lines: string[] = [];
  const print = (line: string) => {
    lines.push(line);
  };
  const code = await runLayoutsCommand(args, print, fetcher, url);
  return { code, out: lines.join('\n') };
}

describe('cli layouts check', () => {
  it('sums up an airport’s layout: elements, gates, stands, size and terminals', async () => {
    const { code, out } = await run(['check', 'kjfk'], answers);
    expect(code).toBe(0);
    expect(out).toContain('KJFK: 19 elements, data as of 2026-06-15');
    expect(out).toContain('gates 7, in a terminal 6, stands 2');
    expect(out).toMatch(/served \d+ KB \(\d+ KB gzipped\)/u);
    expect(out).toContain('Terminal 4: 2 gate(s)');
    expect(out).toContain('Terminal 8: 4 gate(s)');
  });

  it('says what failed, and exits 1', async () => {
    expect(await run(['check', 'KJFK'], failing)).toEqual({
      code: 1,
      out: 'KJFK: Overpass answered 504 for KJFK',
    });
  });

  it('never reaches Overpass itself under tests', async () => {
    const { code, out } = await run(
      ['check', 'KJFK'],
      undefined,
      'https://overpass-api.de/api/interpreter',
    );
    expect(code).toBe(1);
    expect(out).toContain('refused under tests and CI');
  });

  it('prints its usage for anything else', async () => {
    expect((await run([])).code).toBe(2);
    expect((await run(['check'])).out).toContain('Usage:');
  });
});

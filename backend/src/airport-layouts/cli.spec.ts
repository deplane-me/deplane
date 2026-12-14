import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { listReport, runLayoutsCommand } from './cli.js';
import type { Fetcher } from './overpass.js';

// `cli layouts check`, on the made-up layout: what it prints, its verdict,
// and that under tests the real fetch never reaches Overpass; and what
// `cli layouts list` prints.

const STUB = 'http://127.0.0.1:9/api/interpreter';
const answers: Fetcher = () => Promise.resolve(Response.json(OVERPASS_FIXTURE));
const failing: Fetcher = () => Promise.resolve(new Response('busy', { status: 504 }));
/** The made-up layout with only four of its gates: too few to serve. */
const FOUR_GATES = {
  ...OVERPASS_FIXTURE,
  elements: OVERPASS_FIXTURE.elements.filter(
    (element) => element.tags.aeroway !== 'gate' || element.id <= 2004,
  ),
};
const poor: Fetcher = () => Promise.resolve(Response.json(FOUR_GATES));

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
  it('sums up an airport’s layout and says a server would serve it', async () => {
    const { code, out } = await run(['check', 'kjfk'], answers);
    expect(code).toBe(0);
    expect(out).toContain('KJFK: 24 elements, data as of 2026-06-15\n  usable\n');
    expect(out).toContain('gates 12, in a terminal 11, stands 2');
    expect(out).toMatch(/served \d+ KB \(\d+ KB gzipped\)/u);
    expect(out).toContain('Terminal 4: 4 gate(s)');
    expect(out).toContain('Terminal 8: 7 gate(s)');
  });

  it('says why one isn’t good enough', async () => {
    expect((await run(['check', 'KJFK'], poor)).out).toContain(
      '  not usable: 4 gate(s) with a ref, under 10\n',
    );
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

describe('cli layouts list', () => {
  it('lists each checked airport: usable or why not, its gates and when', () => {
    const fetchedAt = new Date('2026-12-14T09:30:00Z');
    expect(
      listReport([
        { icao: 'KJFK', usable: true, why: null, gates: 122, fetchedAt },
        {
          icao: 'PHNL',
          usable: false,
          why: '0% of gates in a terminal, under 70%',
          gates: 30,
          fetchedAt,
        },
      ]),
    ).toBe(
      [
        'KJFK  usable      122 gates  fetched 2026-12-14 09:30',
        'PHNL  not usable  30 gates   fetched 2026-12-14 09:30 0% of gates in a terminal, under 70%',
      ].join('\n'),
    );
    expect(listReport([])).toBe('No airport checked yet.');
  });
});

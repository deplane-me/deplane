import { sql } from 'drizzle-orm';

import { AirportLayouts } from '../src/airport-layouts/airport-layouts.service.js';
import { LAYOUT_AIRPORTS } from '../src/airport-layouts/airports.js';
import { LayoutQueue } from '../src/airport-layouts/layout-queue.service.js';
import { Database } from '../src/core/database/index.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { type Fetcher, storedLayouts } from './support/layouts.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// The layouts of the airports saved flights use (src/airport-layouts/layout-queue.service.ts),
// beside the listed ones: queued on saving and at start or daily, kept only
// when good enough (verdict.ts), not fetched again for 30 days either way, and
// capped at AIRPORT_LAYOUTS_PER_DAY a day (3 here). Overpass is a stand-in
// answering the made-up layout, or, for the airports a test says, it with
// only four gates: too few to serve.
vi.hoisted(() => {
  process.env.AIRPORT_LAYOUTS_PER_DAY = '3';
});

const DAY = 24 * 60 * 60 * 1000;
/** UA 60 flies San Francisco (listed) to Melbourne (not), every day. */
const UA60 = 'UAL60-KSFO-2026-11-27';

const FOUR_GATES = {
  ...OVERPASS_FIXTURE,
  elements: OVERPASS_FIXTURE.elements.filter(
    (element) => element.tags.aeroway !== 'gate' || element.id <= 2004,
  ),
};

/** Overpass: the made-up layout, or four gates of it for the airports in `poor`; and who was asked. */
function overpass() {
  const asked: string[] = [];
  const poor = new Set<string>();
  const fetcher: Fetcher = (_url, init) => {
    const query = new URLSearchParams(typeof init.body === 'string' ? init.body : '').get('data');
    const icao = /"icao"="(?<icao>\w+)"/u.exec(query ?? '')?.groups?.['icao'] ?? '';
    asked.push(icao);
    return Promise.resolve(Response.json(poor.has(icao) ? FOUR_GATES : OVERPASS_FIXTURE));
  };
  return { fetcher, asked, poor };
}

describe('the layouts of the airports saved flights use (e2e)', () => {
  let t: TestApp;
  let stub: ReturnType<typeof overpass>;

  const queued = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<{ key: string }>(
          sql`select key from graphile_worker.jobs where task_identifier = 'refresh-airport-layout' order by run_at`,
        )
    ).rows.map((row) => row.key.replace('layout:', ''));
  /** Every queued fetch run: the clock moved past the last. */
  const fetchAll = () => {
    t.clock.advance(4 * 60 * 60 * 1000);
    return atClock(t.clock, () => t.app.get(JobWorker).runDue('refresh-airport-layout'));
  };
  const destinationLayout = async () => {
    const { data } = await t.gql<{
      flight: { destination: { layout: unknown } };
    }>(`{ flight(id: "${UA60}") { destination { layout { attribution } } } }`);
    return data.flight.destination.layout;
  };
  const save = () => t.gql(`mutation { addFlight(id: "${UA60}") { id } }`);

  beforeEach(async () => {
    stub = overpass();
    t = await startApp(undefined, { overpass: stub.fetcher });
  });

  afterEach(async () => {
    await t.close();
  });

  it('queues a saved flight’s airports, serves a good layout, and keeps a poor one out for 30 days', async () => {
    stub.poor.add('YMML');
    await save();
    expect(await queued()).toEqual(['KSFO', 'YMML']);
    expect(await fetchAll()).toBe(2);
    expect(stub.asked).toEqual(['KSFO', 'YMML']);

    const rows = await storedLayouts(t);
    expect(rows.map((row) => [row.icao, row.usable, row.why])).toEqual([
      ['KSFO', true, null],
      ['YMML', false, '4 gate(s) with a ref, under 10'],
    ]);
    // Melbourne's isn't served; nor fetched again inside 30 days, however often it's wanted.
    expect(await destinationLayout()).toBeNull();
    expect(await t.app.get(LayoutQueue).want(['YMML'])).toEqual([]);
    expect(await t.app.get(JobTasks).checkLayouts()).toBe(true);
    expect(await queued()).not.toContain('YMML');

    // 30 days on, it's checked again; mapped better by then, it's served.
    t.clock.advance(30 * DAY);
    stub.poor.delete('YMML');
    expect(await t.app.get(LayoutQueue).want(['YMML'])).toEqual(['YMML']);
    await fetchAll();
    expect(await destinationLayout()).toEqual({ attribution: '© OpenStreetMap contributors' });
  });

  it('fetches again, inside the 30 days, a layout stored before it had a street side', async () => {
    await save();
    await fetchAll();
    t.clock.advance(DAY);
    const queue = t.app.get(LayoutQueue);
    expect(await queue.want(['KSFO', 'YMML'])).toEqual([]);
    await t.app
      .get(Database)
      .db.execute(
        sql`update airport_layouts set layout = layout - 'doors' - 'stations' - 'taxis' where icao = 'YMML'`,
      );
    // It's served as it is meanwhile, and queued once.
    const { data } = await t.gql(
      `{ flight(id: "${UA60}") { destination { layout { doors { id } stations { id } taxis { id } } } } }`,
    );
    expect(data).toEqual({
      flight: { destination: { layout: { doors: [], stations: [], taxis: [] } } },
    });
    expect(await queue.want(['KSFO', 'YMML'])).toEqual(['YMML']);
    expect(await queue.want(['YMML'])).toEqual([]);
    await fetchAll();
    t.clock.advance(DAY);
    expect(await queue.want(['YMML'])).toEqual([]);
  });

  it('fetches again, inside the 30 days, a layout stored before its runways had names', async () => {
    await save();
    await fetchAll();
    t.clock.advance(DAY);
    const queue = t.app.get(LayoutQueue);
    await t.app
      .get(Database)
      .db.execute(
        sql`update airport_layouts set layout = layout #- '{runways,0,ref}' where icao = 'YMML'`,
      );
    // It's served meanwhile, unnamed, and queued once.
    const { data } = await t.gql(
      `{ flight(id: "${UA60}") { destination { layout { runways { ref } } } } }`,
    );
    expect(data).toEqual({
      flight: { destination: { layout: { runways: [{ ref: null }] } } },
    });
    expect(await queue.want(['KSFO', 'YMML'])).toEqual(['YMML']);
    await fetchAll();
    t.clock.advance(DAY);
    expect(await queue.want(['YMML'])).toEqual([]);
  });

  it('stops serving a layout that a later fetch finds poor', async () => {
    await save();
    await fetchAll();
    const layouts = t.app.get(AirportLayouts);
    expect(await layouts.layout('YMML')).not.toBeNull();
    stub.poor.add('YMML');
    expect(await layouts.refresh('YMML')).toBe(true);
    expect(await layouts.layout('YMML')).toBeNull();
    expect((await layouts.list()).find((row) => row.icao === 'YMML')).toMatchObject({
      usable: false,
      why: '4 gate(s) with a ref, under 10',
      gates: 4,
    });
  });

  it('brings in at most AIRPORT_LAYOUTS_PER_DAY airports a day; the listed ones aren’t counted', async () => {
    const queue = t.app.get(LayoutQueue);
    expect(await queue.want(['EGLL', 'LPPT', 'YSSY', 'NZCH', 'KJFK'])).toEqual([
      'KJFK',
      'EGLL',
      'LPPT',
      'YSSY',
    ]);
    expect(await queue.want(['NZCH'])).toEqual([]);
    // The listed airports are queued whatever the cap.
    expect((await queue.scheduleDue()).length).toBe(LAYOUT_AIRPORTS.length - 1);
    t.clock.advance(DAY);
    expect(await queue.want(['NZCH'])).toEqual(['NZCH']);
  });

  it('at start and daily, queues the airports of flights saved before (no request yet)', async () => {
    await save();
    // As a flight saved before this: no request, no job.
    await t.app.get(Database).db.execute(sql`truncate airport_layout_requests`);
    await t.app.get(Database).db.execute(sql`truncate graphile_worker._private_jobs`);
    expect(await t.app.get(JobTasks).checkLayouts()).toBe(true);
    expect(await queued()).toContain('YMML');
    expect(await queued()).toHaveLength(LAYOUT_AIRPORTS.length + 1);
  });
});

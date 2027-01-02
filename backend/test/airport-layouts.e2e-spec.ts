import { AirportLayouts } from '../src/airport-layouts/airport-layouts.service.js';
import { LAYOUT_AIRPORTS } from '../src/airport-layouts/airports.js';
import { FETCH_SPACING_MS } from '../src/airport-layouts/layout-queue.service.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { type Fetcher, storedLayouts, storeLayout } from './support/layouts.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// The airports' layouts from OpenStreetMap (src/airport-layouts/): a job per
// airport fetches one from Overpass (here a stand-in fetch with a made-up
// layout: tests never reach Overpass) when there's none or it's 30 days
// old; the API serves it on Airport.layout, with OpenStreetMap's
// attribution, and joins each end's gate to it as gatePlace. A read never
// fetches; a failed fetch keeps the old layout.

const DAY = 24 * 60 * 60 * 1000;
/** When the last airport's fetch is due, after the first. */
const ALL_QUEUED_MS = (LAYOUT_AIRPORTS.length - 1) * FETCH_SPACING_MS;
/** When the fetches ran: noon in San Francisco (startApp's clock), plus ALL_QUEUED_MS. */
const FETCHED_AT = new Date(Date.parse('2026-11-27T20:00:00Z') + ALL_QUEUED_MS).toISOString();

const QUERY = `query($on: LocalDate!) {
  flightsByNumber(airline: "DL", number: "671", on: $on) {
    origin { icao layout {
      attribution attributionUrl license dataAsOf fetchedAt
      terminals { id name rings hasGates }
      gates { id ref terminal coordinates { latitude longitude } }
      jetBridges { id points widthMeters }
      aprons { id name hasGates }
      runways { id ref widthMeters }
      taxiways { id ref widthMeters }
      doors { id terminal coordinates { latitude longitude } }
      stations { id name network coordinates { latitude longitude } }
      taxis { id name coordinates { latitude longitude } }
    } }
    destination { icao layout { attribution } }
    departure { gate gatePlace { ref terminal match coordinates { latitude longitude } } }
    arrival { gate gatePlace { ref } }
  }
}`;

interface Answer {
  flightsByNumber: {
    origin: { layout: Record<string, unknown> | null };
    destination: { layout: unknown };
    departure: { gate: string; gatePlace: Record<string, unknown> | null };
    arrival: { gatePlace: unknown };
  }[];
}

/** Overpass as the tests have it: the made-up layout, or a failure; and what was asked. */
function overpass() {
  const asked: { url: string; init: RequestInit; icao: string | undefined }[] = [];
  const state = { failing: false };
  const fetcher: Fetcher = (url, init) => {
    const query = new URLSearchParams(typeof init.body === 'string' ? init.body : '').get('data');
    asked.push({ url, init, icao: /"icao"="(?<icao>\w+)"/u.exec(query ?? '')?.groups?.['icao'] });
    return Promise.resolve(
      state.failing ? new Response('Too busy', { status: 504 }) : Response.json(OVERPASS_FIXTURE),
    );
  };
  return { fetcher, asked, state };
}

describe('airport layouts (e2e)', () => {
  let t: TestApp;
  let stub: ReturnType<typeof overpass>;

  const fetchDue = () =>
    atClock(t.clock, () => t.app.get(JobWorker).runDue('refresh-airport-layout'));
  /** Every airport's fetch, queued a few minutes apart: the clock moved past the last, and run. */
  const fetchAll = () => {
    t.clock.advance(ALL_QUEUED_MS);
    return fetchDue();
  };
  const check = () => t.app.get(JobTasks).checkLayouts();
  const ask = async () => {
    const { data, errors } = await t.gql<Answer>(QUERY, { on: '2026-11-27' });
    expect(errors).toBeUndefined();
    const [flight] = data.flightsByNumber;
    if (flight === undefined) {
      throw new Error('no DL 671');
    }
    return flight;
  };

  beforeEach(async () => {
    stub = overpass();
    t = await startApp(undefined, { overpass: stub.fetcher });
  });

  afterEach(async () => {
    await t.close();
  });

  it('fetches JFK’s layout in a job, and serves it with its attribution and the gate on it', async () => {
    // None yet: null, and the read asked Overpass nothing.
    const before = await ask();
    expect(before.origin.layout).toBeNull();
    expect(before.departure.gatePlace).toBeNull();
    expect(stub.asked).toHaveLength(0);

    expect(await check()).toBe(true);
    // The first is due at once; the rest a few minutes apart.
    expect(await fetchDue()).toBe(1);
    expect(await fetchAll()).toBe(LAYOUT_AIRPORTS.length - 1);
    expect(stub.asked.map((asked) => asked.icao)).toEqual(LAYOUT_AIRPORTS);
    expect(new Headers(stub.asked[0]?.init.headers).get('User-Agent')).toMatch(
      /^Deplane\/\S+ \(\+https:\/\/deplane\.me\)$/u,
    );

    const flight = await ask();
    expect(flight.origin.layout).toMatchObject({
      attribution: '© OpenStreetMap contributors',
      attributionUrl: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL-1.0',
      dataAsOf: '2026-06-15T12:00:00Z',
      fetchedAt: FETCHED_AT.replace('.000Z', 'Z'),
      aprons: [{ id: 'way/5001', name: 'Apron A', hasGates: false }],
      runways: [{ id: 'way/6001', ref: '4L/22R', widthMeters: 61 }],
      taxiways: [
        { id: 'way/6002', ref: 'A', widthMeters: 23 },
        { id: 'way/6003', ref: 'B', widthMeters: null },
      ],
      // The street side: not the door onto the apron.
      doors: [
        {
          id: 'node/7001',
          terminal: 'Terminal 4',
          coordinates: { latitude: 40.64, longitude: -73.788 },
        },
        {
          id: 'node/7002',
          terminal: 'Terminal 8',
          coordinates: { latitude: 40.649, longitude: -73.778 },
        },
      ],
      stations: [
        {
          id: 'node/7004',
          name: 'Terminal 4',
          network: 'Airport Train',
          coordinates: { latitude: 40.6395, longitude: -73.788 },
        },
      ],
      taxis: [
        {
          id: 'node/7005',
          name: null,
          coordinates: { latitude: 40.6397, longitude: -73.7875 },
        },
      ],
    });
    expect(flight.origin.layout?.['terminals']).toMatchObject([
      { id: 'way/1001', name: 'Terminal 8', hasGates: true },
      { id: 'relation/9001', name: 'Terminal 4', hasGates: true },
    ]);
    expect(flight.origin.layout?.['gates']).toContainEqual({
      id: 'node/2001',
      ref: 'B24',
      terminal: 'Terminal 4',
      coordinates: { latitude: 40.6415, longitude: -73.787 },
    });
    expect(flight.departure).toEqual({
      gate: 'B24',
      gatePlace: {
        ref: 'B24',
        terminal: 'Terminal 4',
        match: 'EXACT',
        coordinates: { latitude: 40.6415, longitude: -73.787 },
      },
    });
    // Reads never fetch.
    expect(stub.asked).toHaveLength(LAYOUT_AIRPORTS.length);
  });

  it('fetches again only after 30 days, and keeps the old layout when that fails', async () => {
    await check();
    await fetchAll();
    expect(await check()).toBe(false);
    expect(await fetchDue()).toBe(0);

    t.clock.advance(30 * DAY);
    stub.state.failing = true;
    expect(await check()).toBe(true);
    expect(await fetchAll()).toBe(0);
    expect(stub.asked).toHaveLength(2 * LAYOUT_AIRPORTS.length);
    const kept = await storedLayouts(t);
    expect(kept).toHaveLength(LAYOUT_AIRPORTS.length);
    expect(new Set(kept.map((row) => row.fetchedAt.toISOString()))).toEqual(new Set([FETCHED_AT]));
    expect((await ask()).departure.gatePlace).toMatchObject({ ref: 'B24' });
  });

  it('reads the table again after 5 minutes, so a layout another pod fetched shows', async () => {
    const layouts = t.app.get(AirportLayouts);
    expect(await layouts.layout('KJFK')).toBeNull();
    await storeLayout(t);
    // What it read is kept a while…
    expect(await layouts.layout('KJFK')).toBeNull();
    t.clock.advance(5 * 60 * 1000);
    // …then read again.
    expect((await layouts.layout('KJFK'))?.layout.gates).toHaveLength(12);
    expect(stub.asked).toHaveLength(0);
  });
});

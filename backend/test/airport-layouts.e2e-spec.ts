import { AirportLayouts } from '../src/airport-layouts/airport-layouts.service.js';
import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { type Fetcher, OverpassAnswer } from '../src/airport-layouts/overpass.js';
import { Database } from '../src/core/database/index.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// The airports' layouts from OpenStreetMap (src/airport-layouts/): a job per
// airport fetches one from Overpass (here a stand-in fetch with a made-up
// layout: tests never reach Overpass) when there's none or it's 30 days
// old; the API serves it on Airport.layout, with OpenStreetMap's
// attribution, and joins each end's gate to it as gatePlace. A read never
// fetches; a failed fetch keeps the old layout.

const DAY = 24 * 60 * 60 * 1000;

const QUERY = `query($on: LocalDate!) {
  flightsByNumber(airline: "DL", number: "671", on: $on) {
    origin { icao layout {
      attribution attributionUrl license dataAsOf fetchedAt
      terminals { id name rings }
      gates { id ref terminal coordinates { latitude longitude } }
      jetBridges { id points widthMeters }
      aprons { id name }
      runways { id widthMeters }
      taxiways { id widthMeters }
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
  const asked: { url: string; init: RequestInit }[] = [];
  const state = { failing: false };
  const fetcher: Fetcher = (url, init) => {
    asked.push({ url, init });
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
    expect(await fetchDue()).toBe(1);
    expect(stub.asked).toHaveLength(1);
    expect(new Headers(stub.asked[0]?.init.headers).get('User-Agent')).toMatch(
      /^Deplane\/\S+ \(\+https:\/\/deplane\.me\)$/u,
    );

    const flight = await ask();
    expect(flight.origin.layout).toMatchObject({
      attribution: '© OpenStreetMap contributors',
      attributionUrl: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL-1.0',
      dataAsOf: '2026-06-15T12:00:00Z',
      fetchedAt: '2026-11-27T20:00:00Z',
      aprons: [{ id: 'way/5001', name: 'Apron A' }],
      runways: [{ id: 'way/6001', widthMeters: 61 }],
      taxiways: [
        { id: 'way/6002', widthMeters: 23 },
        { id: 'way/6003', widthMeters: null },
      ],
    });
    expect(flight.origin.layout?.['terminals']).toMatchObject([
      { id: 'way/1001', name: 'Terminal 8' },
      { id: 'relation/9001', name: 'Terminal 4' },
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
    // Los Angeles has no layout: null there, and its gate has no place.
    expect(flight.destination.layout).toBeNull();
    expect(flight.arrival.gatePlace).toBeNull();
    // Reads never fetch.
    expect(stub.asked).toHaveLength(1);
  });

  it('fetches again only after 30 days, and keeps the old layout when that fails', async () => {
    await check();
    await fetchDue();
    expect(await check()).toBe(false);
    expect(await fetchDue()).toBe(0);

    t.clock.advance(30 * DAY);
    stub.state.failing = true;
    expect(await check()).toBe(true);
    expect(await fetchDue()).toBe(0);
    expect(stub.asked).toHaveLength(2);
    const kept = await t.app.get(Database).db.select().from(airportLayouts);
    expect(kept.map((row) => [row.icao, row.fetchedAt])).toEqual([
      ['KJFK', new Date('2026-11-27T20:00:00Z')],
    ]);
    expect((await ask()).departure.gatePlace).toMatchObject({ ref: 'B24' });
  });

  it('reads the table again after 5 minutes, so a layout another pod fetched shows', async () => {
    const layouts = t.app.get(AirportLayouts);
    expect(await layouts.layout('KJFK')).toBeNull();
    const { layout, dataAsOf } = normalizeLayout(OverpassAnswer.parse(OVERPASS_FIXTURE));
    await t.app
      .get(Database)
      .db.insert(airportLayouts)
      .values({ icao: 'KJFK', layout, dataAsOf, fetchedAt: t.clock.now() });
    // What it read is kept a while…
    expect(await layouts.layout('KJFK')).toBeNull();
    t.clock.advance(5 * 60 * 1000);
    // …then read again.
    expect((await layouts.layout('KJFK'))?.layout.gates).toHaveLength(7);
    expect(stub.asked).toHaveLength(0);
  });
});

import { aeroFlight, aeroScheduled, flights } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';
import { byNumber } from './support/queries.js';

// The bounds a search by number sends /flights/{ident}, against the AeroAPI
// stub (aeroapi-search.e2e-spec.ts says how). AeroAPI refuses a bound more
// than 2 days ahead (HTTP 400 INVALID_ARGUMENT) and has nothing from more
// than about 10 days back, so a day's window is cut to what's inside, by
// instants; a day running past now + 2 days gets the rest from /schedules.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + (process.pid % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

// At this, now + 2 days less the 5 minutes' margin is 2026-11-30T04:01Z.
const LATE_EVENING = '2026-11-28T04:06:00Z';

const LAX = { code: 'KLAX', code_icao: 'KLAX', code_iata: 'LAX', timezone: 'America/Los_Angeles' };

/** UA 60's morning leg on 29 Nov, San Francisco to Los Angeles, live. */
const MORNING = aeroFlight({
  fa_flight_id: 'UAL60-1795100000-airline-0005',
  destination: LAX,
  scheduled_out: '2026-11-29T16:00:00Z',
  estimated_out: '2026-11-29T16:00:00Z',
  scheduled_off: '2026-11-29T16:15:00Z',
  estimated_off: '2026-11-29T16:15:00Z',
  scheduled_on: '2026-11-29T17:20:00Z',
  estimated_on: '2026-11-29T17:20:00Z',
  scheduled_in: '2026-11-29T17:30:00Z',
  estimated_in: '2026-11-29T17:30:00Z',
});

const timetable = (overrides: Record<string, unknown>) =>
  aeroScheduled({ ident: 'UAL60', ident_icao: 'UAL60', ident_iata: 'UA60', ...overrides });

describe('/flights/{ident}’s bounds (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp | undefined;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(() => {
    stub.reset();
  });

  afterEach(async () => {
    await t?.close();
  });

  const at = async (now: string) => {
    t = await startApp(now);
    return t;
  };
  const bounds = () => stub.requests.map((each) => [each.path, each.query.start, each.query.end]);

  it('sends a day wholly inside them as it is', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await byNumber(await at('2026-11-27T20:00:00Z'), 'UA', '60');
    expect(bounds()).toEqual([['/flights/UAL60', '2026-11-26T10:00:00Z', '2026-11-28T12:00:00Z']]);
  });

  it('cuts a day running past now + 2 days short, and asks the timetable for the rest', async () => {
    stub
      .on('/flights/UAL60', flights(MORNING))
      .on('/schedules/2026-11-30T04:01:00Z/2026-11-30T12:00:00Z', {
        body: {
          scheduled: [
            // The morning's again: not listed twice.
            timetable({
              scheduled_out: '2026-11-29T16:00:00Z',
              scheduled_in: '2026-11-29T17:30:00Z',
            }),
            // The evening's, from Los Angeles, past the limit: only in the timetable.
            timetable({
              origin: 'KLAX',
              origin_icao: 'KLAX',
              origin_iata: 'LAX',
              origin_lid: 'LAX',
              destination: 'YMML',
              destination_icao: 'YMML',
              destination_iata: 'MEL',
              destination_lid: null,
              scheduled_out: '2026-11-30T06:55:00Z',
              scheduled_in: '2026-11-30T22:35:00Z',
            }),
          ],
          num_pages: 1,
        },
      });
    const { data, errors } = await byNumber(await at(LATE_EVENING), 'UA', '60', '2026-11-29');
    expect(errors).toBeUndefined();
    expect(data.flightsByNumber.map((each) => [each.id, each.departure.gate])).toEqual([
      ['UAL60-KSFO-2026-11-29', 'G98'],
      ['UAL60-KLAX-2026-11-29', null],
    ]);
    expect(bounds()).toEqual([
      ['/flights/UAL60', '2026-11-28T10:00:00Z', '2026-11-30T04:01:00Z'],
      ['/schedules/2026-11-30T04:01:00Z/2026-11-30T12:00:00Z', undefined, undefined],
    ]);
  });

  it('asks only the timetable for a day wholly past now + 2 days', async () => {
    await byNumber(await at(LATE_EVENING), 'UA', '60', '2026-12-01');
    expect(stub.paths()).toEqual(['/schedules/2026-11-30T10:00:00Z/2026-12-02T12:00:00Z']);
  });

  it('asks /flights for a day in UTC+14 that’s 3 days ahead by UTC’s date, under 2 by the clock', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await byNumber(await at('2026-11-27T23:00:00Z'), 'UA', '60', '2026-11-30');
    expect(bounds()[0]).toEqual(['/flights/UAL60', '2026-11-29T10:00:00Z', '2026-11-29T22:55:00Z']);
  });

  it('asks /flights for a day in UTC−12 that’s 11 days back by UTC’s date, under 10 by the clock', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await byNumber(await at('2026-11-28T01:00:00Z'), 'UA', '60', '2026-11-17');
    expect(bounds()[0]).toEqual(['/flights/UAL60', '2026-11-18T01:05:00Z', '2026-11-18T12:00:00Z']);
  });
});

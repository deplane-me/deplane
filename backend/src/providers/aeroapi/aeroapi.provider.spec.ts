import type { CallContext } from '../provider.js';
import type { CallLedger } from '../usage/ledger.js';
import { AeroApiProvider } from './aeroapi.provider.js';
import { AeroApiClient } from './client.js';

// The AeroAPI adapter's less-travelled answers, with fetch stubbed: made-up
// bodies in AeroAPI's shape, by path. (The e2e tests run it over HTTP.)
const context: CallContext = { purpose: 'search' };
const passThrough: CallLedger = { call: async (_spec, send) => (await send()).value };

function provider(answers: Record<string, unknown>, ledger: CallLedger = passThrough) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const path = new URL(String(input instanceof Request ? input.url : input)).pathname.replace(
      '/aeroapi',
      '',
    );
    const body = answers[decodeURIComponent(path)];
    return Promise.resolve(
      body === undefined ? new Response('{}', { status: 404 }) : Response.json(body),
    );
  });
  const client = new AeroApiClient('https://aeroapi.test/aeroapi/', 'key', ledger);
  return new AeroApiProvider(client, () => new Date('2026-11-27T20:00:00Z'));
}

describe('the AeroAPI adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads an operator’s codes, name and country, and nothing else', async () => {
    const aero = provider({
      '/operators/SKW': {
        icao: 'SKW',
        iata: 'OO',
        callsign: 'SKYWEST',
        name: 'SkyWest',
        country: 'US',
        phone: '+1 435 634 3000',
        url: 'https://www.skywest.example',
      },
    });
    expect(await aero.airline('SKW', context)).toEqual({
      icao: 'SKW',
      iata: 'OO',
      name: 'SkyWest',
      country: 'US',
    });
    expect(await aero.airline('ZZZ', context)).toBeNull();
  });

  it('reads a track, in feet and miles an hour, and none for a flight it lacks', async () => {
    const aero = provider({
      '/flights/X-1/track': {
        positions: [
          {
            timestamp: '2026-11-27T19:50:00Z',
            latitude: 40.64,
            longitude: -73.78,
            altitude: 0,
            groundspeed: 10,
            heading: 220,
            update_type: 'X',
          },
          { timestamp: '2026-11-27T20:10:00Z', latitude: 40.7, longitude: -73.7, altitude: 32 },
        ],
      },
    });
    expect(await aero.groundTrack('X-1', context)).toEqual([
      {
        at: new Date('2026-11-27T19:50:00Z'),
        latitude: 40.64,
        longitude: -73.78,
        altitudeFeet: 0,
        groundSpeedMph: 12,
        heading: 220,
      },
      {
        at: new Date('2026-11-27T20:10:00Z'),
        latitude: 40.7,
        longitude: -73.7,
        altitudeFeet: 3200,
        groundSpeedMph: null,
        heading: null,
      },
    ]);
    expect(await aero.groundTrack('X-2', context)).toEqual([]);
  });

  it('reads an airport', async () => {
    const aero = provider({
      '/airports/KOAK': {
        airport_code: 'KOAK',
        code_icao: 'KOAK',
        code_iata: 'OAK',
        code_lid: 'OAK',
        name: 'Oakland Intl',
        city: 'Oakland',
        country_code: 'US',
        latitude: 37.72,
        longitude: -122.22,
        timezone: 'America/Los_Angeles',
      },
    });
    expect(await aero.airport('KOAK', context)).toMatchObject({
      icao: 'KOAK',
      iata: 'OAK',
      timeZone: 'America/Los_Angeles',
    });
    expect(await aero.airport('ZZZZ', context)).toBeNull();
  });

  it('asks no timetable for a suffixed number, or a day beyond it', async () => {
    const aero = provider({ '/flights/UAL60A': { flights: [] } });
    expect(await aero.byNumber('UAL', '60A', '2026-11-27', context)).toEqual([]);
    expect(await aero.byNumber('UAL', '60', '2028-01-01', context)).toEqual([]);
    expect(
      await aero.byRoute(
        { originIcao: 'KSFO', destinationIcao: 'KJFK', localDate: '2028-01-01', timeZone: 'UTC' },
        context,
      ),
    ).toEqual([]);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it('asks two pages for a route, and three for an airport alone: its first 45 flights', async () => {
    const aero = provider({});
    const route = { originIcao: 'KATL', localDate: '2026-11-27', timeZone: 'America/New_York' };
    await aero.byRoute({ ...route, destinationIcao: 'KJFK' }, context);
    await aero.byRoute({ ...route, destinationIcao: null }, context);
    const asked = vi.mocked(fetch).mock.calls.map(([input]) => new URL(new Request(input).url));
    expect(
      asked.map((url) => [url.searchParams.get('destination'), url.searchParams.get('max_pages')]),
    ).toEqual([
      ['KJFK', '2'],
      [null, '3'],
    ]);
  });

  it('falls back to the number when the provider’s id finds nothing', async () => {
    const aero = provider({
      '/flights/GONE-1': { flights: [] },
      '/flights/UAL60': { flights: [] },
    });
    const ref = {
      externalId: 'GONE-1',
      airlineIcao: 'UAL',
      flightNumber: '60',
      originIcao: 'KSFO',
      localDepartureDate: '2026-11-27',
    };
    expect(await aero.leg(ref, context)).toEqual([]);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3);
  });

  it('reports a network failure as the provider being unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const client = new AeroApiClient('https://aeroapi.test/aeroapi', 'key', passThrough);
    const aero = new AeroApiProvider(client, () => new Date('2026-11-27T20:00:00Z'));
    await expect(aero.byExternalId('X-1', context)).rejects.toMatchObject({
      name: 'ProviderFailure',
      status: null,
    });
  });
});

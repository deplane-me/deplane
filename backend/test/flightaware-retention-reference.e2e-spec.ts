import { sql } from 'drizzle-orm';

import { runFlightAwareCommand } from '../src/retention/cli.js';
import { days, minutes } from '../src/time.js';
import { FLIGHT, POLLED, retained } from './support/retention.js';

// The retention job (src/retention/) over the airports and airlines filled
// in from FlightAware (rewritten from the bundled data, refreshed for a
// tracked flight, else reduced to codes), the purge, and `cli flightaware`.
// The flight's own tables: flightaware-retention.e2e-spec.ts.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 15_401) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const RAW_KEPT = sql`select 1 from flight_observations where data_source = 'live' and payload is not null`;
const DIVERSION = {
  airport_code: 'ZZZA',
  code_icao: 'ZZZA',
  code_iata: 'ZZA',
  code_lid: null,
  name: 'Diversion Field, again',
  city: 'Somewhere',
  country_code: 'US',
  latitude: 40.64,
  longitude: -73.78,
  timezone: 'America/New_York',
};

describe('FlightAware’s airports and airlines past their time, and the purge (e2e, against a stub)', () => {
  const x = retained(port);
  const old = new Date(POLLED);

  /** ZZZA, filled in from FlightAware, where the tracked flight is now diverted to. */
  const divertToOne = async () => {
    await x.run(sql`insert into airports (icao, iata, lid, name, city, country_code, latitude, longitude, time_zone, source, updated_at) values
      ('ZZZA', 'ZZA', null, 'Diversion Field', 'Somewhere', 'US', 40.64, -73.78, 'America/New_York', 'aeroapi', ${old})`);
    await x.run(sql`update flight_state set actual_dest_icao = 'ZZZA' where data_source = 'live'`);
  };

  it('rewrites one from the bundled data, refreshes one a tracked flight needs, and reduces the rest to codes', async () => {
    // San Francisco and United as if FlightAware had filled them in: the bundled data has them.
    await x.run(
      sql`update airports set source = 'aeroapi', name = 'From FlightAware', updated_at = ${old} where icao = 'KSFO'`,
    );
    await x.run(
      sql`update airlines set source = 'aeroapi', name = 'From FlightAware', updated_at = ${old} where icao = 'UAL'`,
    );
    await divertToOne();
    // And two the bundled data hasn't, that nothing needs.
    await x.run(sql`insert into airports (icao, iata, lid, name, city, country_code, latitude, longitude, time_zone, source, updated_at) values
      ('ZZZB', 'ZZB', 'ZZB', 'Gone Field', 'Elsewhere', 'US', 47.45, -122.31, 'America/Los_Angeles', 'aeroapi', ${old})`);
    await x.run(sql`insert into airlines (icao, iata, name, country, callsign, source, updated_at) values
      ('ZZX', 'ZX', 'Gone Air', 'US', 'GONE', 'aeroapi', ${old})`);
    x.stub.on('/airports/ZZZA', { body: DIVERSION });

    x.at(POLLED + days(25) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({
      airportsBundled: 1,
      airportsRefreshed: 1,
      airportsExpired: 1,
      airlinesBundled: 1,
      airlinesExpired: 1,
    });
    expect(x.stub.paths()).toContain('/airports/ZZZA');
    expect(
      await x.rows(
        sql`select icao, name, source from airports where icao in ('KSFO', 'ZZZA') order by icao`,
      ),
    ).toEqual([
      { icao: 'KSFO', name: 'San Francisco International Airport', source: 'ourairports' },
      { icao: 'ZZZA', name: 'Diversion Field, again', source: 'aeroapi' },
    ]);
    expect(await x.one(sql`select * from airports where icao = 'ZZZB'`)).toMatchObject({
      icao: 'ZZZB',
      iata: 'ZZB',
      lid: 'ZZB',
      name: 'ZZZB',
      city: null,
      country_code: null,
      latitude: null,
      longitude: null,
      // Worked out from where it was, not FlightAware's word for it.
      time_zone: 'America/Los_Angeles',
      source: 'expired',
    });
    expect(await x.one(sql`select source from airlines where icao = 'UAL'`)).toEqual({
      source: 'bundled',
    });
    expect(
      await x.one(
        sql`select icao, iata, name, country, callsign, source from airlines where icao = 'ZZX'`,
      ),
    ).toEqual({
      icao: 'ZZX',
      iata: 'ZX',
      name: 'ZZX',
      country: null,
      callsign: null,
      source: 'expired',
    });
    // The refreshed one starts a new clock: the next day's sweep leaves it.
    x.at(POLLED + days(26) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({
      airportsRefreshed: 0,
      airportsExpired: 0,
    });
  });

  it('reduces one a tracked flight needs when FlightAware can’t answer for it', async () => {
    await divertToOne();
    x.stub.on('/airports/ZZZA', {
      status: 503,
      body: { title: 'down', reason: '', detail: '', status: 503 },
    });
    x.at(POLLED + days(25) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ airportsExpired: 1 });
    expect(await x.one(sql`select source, time_zone from airports where icao = 'ZZZA'`)).toEqual({
      source: 'expired',
      time_zone: 'America/New_York',
    });
    // Its coordinates are unknown, not 0,0: null.
    const { data } = await x.t.gql<{
      myFlights: {
        flights: { divertedTo: unknown; origin: { coordinates: { latitude: number } | null } }[];
      };
    }>(
      '{ myFlights { flights { divertedTo { icao coordinates { latitude longitude } } origin { coordinates { latitude longitude } } } } }',
    );
    const [flight] = data.myFlights.flights;
    expect(flight?.divertedTo).toEqual({
      icao: 'ZZZA',
      coordinates: null,
    });
    expect(flight?.origin.coordinates?.latitude).toBeCloseTo(37.62, 1);
  });

  it('purges all of it at once, however recent, and every live flight with flights', async () => {
    expect((await x.retention.purge({ dryRun: true })).counts.observations).toBe(2);
    expect(await x.count(RAW_KEPT)).toBe(2);

    expect((await x.retention.purge()).counts).toMatchObject({
      observations: 2,
      flightState: 1,
      codeshares: 1,
    });
    expect(await x.count(RAW_KEPT)).toBe(0);
    // The flight's own record is still there.
    expect(await x.count(sql`select 1 from flight_legs where data_source = 'live'`)).toBe(1);

    await x.t.preview(`mutation { addFlight(id: "${FLIGHT}") { id } }`);
    const previews = sql`select 1 from flight_legs where data_source = 'preview'`;
    const before = await x.count(previews);
    expect(before).toBeGreaterThan(0);
    expect((await x.retention.purge({ flights: true })).counts.flightLegs).toBe(1);
    expect(await x.count(sql`select 1 from flight_legs where data_source = 'live'`)).toBe(0);
    expect(await x.count(previews)).toBe(before);
    const { data } = await x.t.gql<{ myFlights: { flights: unknown[] } }>(
      '{ myFlights { flights { id } } }',
    );
    expect(data.myFlights.flights).toEqual([]);
  });

  it('purges the details a sweep left in a saved flight’s log', async () => {
    x.at(POLLED + days(25) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ flightState: 0, flightChanges: 0 });
    expect((await x.retention.purge()).counts).toMatchObject({ flightState: 1, flightChanges: 1 });
    expect(
      await x.one(sql`select dep_gate, dep_terminal, arr_gate, arr_terminal, baggage, aircraft_registration,
        aircraft_type_code, seats_first, seats_business, seats_economy, inbound_external_id, provider_status
        from flight_state where data_source = 'live'`),
    ).toEqual({
      dep_gate: null,
      dep_terminal: null,
      arr_gate: null,
      arr_terminal: null,
      baggage: null,
      aircraft_registration: null,
      aircraft_type_code: null,
      seats_first: null,
      seats_business: null,
      seats_economy: null,
      inbound_external_id: null,
      provider_status: null,
    });
    expect(
      await x.one(sql`select reported ? 'departure.gate' as gate, reported ? 'aircraft.registration' as tail,
        reported ->> 'departure.actualOff' as off from flight_state where data_source = 'live'`),
    ).toEqual({ gate: false, tail: false, off: '2026-11-28T07:18:00.000Z' });
    expect(
      await x.rows(sql`select field from flight_changes where data_source = 'live' order by id`),
    ).toEqual([{ field: 'departure.actualOut' }, { field: 'departure.actualOff' }]);
    expect((await x.retention.purge()).counts).toMatchObject({ flightState: 0, flightChanges: 0 });
  });

  it('runs from the CLI: a purge needs --yes, a dry run changes nothing', async () => {
    const out: string[] = [];
    const err: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      out.push(line);
    });
    vi.spyOn(console, 'error').mockImplementation((line: string) => {
      err.push(line);
    });
    expect(await runFlightAwareCommand(['purge'])).toBe(2);
    expect(err.join('\n')).toContain('--yes');
    expect(await runFlightAwareCommand(['nonsense'])).toBe(2);
    expect(await runFlightAwareCommand(['purge', '--dry-run'])).toBe(0);
    expect(out.join('\n')).toContain('dry run: nothing was changed');
    expect(await x.count(RAW_KEPT)).toBe(2);
    expect(await runFlightAwareCommand(['purge', '--yes'])).toBe(0);
    expect(await x.count(RAW_KEPT)).toBe(0);
    expect(await runFlightAwareCommand(['sweep'])).toBe(0);
    vi.restoreAllMocks();
  });
});

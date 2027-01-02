import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';

// A flight's plane (src/graphql/aircraft.resolver.ts), on the fake provider:
// UA 60, UA 1176 and UA 1175 are all N27965, a real 787-9 in the bundled
// registry. Nothing here asks the provider.

const LA_TO_SF = 'UAL1176-KLAX-2026-11-27';
const TO_MELBOURNE = 'UAL60-KSFO-2026-11-27';

interface SamePlane {
  flights: { id: string }[];
  since: string;
}

describe('a flight’s plane (e2e, fake provider)', () => {
  let t: TestApp;

  const add = async (id: string) => {
    const { errors } = await t.gql(`mutation { addFlight(id: "${id}") { id } }`);
    expect(errors).toBeUndefined();
  };
  const samePlane = async (id: string) => {
    const { data, errors } = await t.gql<{
      flight: { samePlane: SamePlane | null };
    }>(`{ flight(id: "${id}") { samePlane { flights { id } since } } }`);
    expect(errors).toBeUndefined();
    return data.flight.samePlane;
  };

  const departure = async (id: string) => {
    const { data } = await t.gql<{ flight: { departure: { scheduledOut: string } } }>(
      `{ flight(id: "${id}") { departure { scheduledOut } } }`,
    );
    return data.flight.departure.scheduledOut;
  };

  beforeEach(async () => {
    t = await startApp();
    await add(TO_MELBOURNE);
  });

  afterEach(async () => {
    await t.close();
  });

  it('is told as the registry has it, among the others of its type', async () => {
    const before = await t.calls();
    const { data, errors } = await t.gql(`{ flight(id: "${TO_MELBOURNE}") { aircraft {
      registry { builtYear certifiedOn serialNumber transponderCode engine { maker name thrustPounds }
        earlier { name shape until } builtFor { customer } line { about } asOf }
      fleet { registered airlineRegistered airlineRank delivered { count by asOf airlines { basis asOf most { name count color } } } }
    } } }`);
    expect(errors).toBeUndefined();
    expect(data).toEqual({
      flight: {
        aircraft: {
          registry: {
            builtYear: 2016,
            certifiedOn: '2016-02-20',
            serialNumber: '37815',
            transponderCode: 'A2CB33',
            engine: { maker: 'GE', name: 'GEnx-1B', thrustPounds: 76_700 },
            earlier: [],
            builtFor: null,
            line: null,
            asOf: '2026-12-29',
          },
          fleet: {
            registered: 121,
            airlineRegistered: 66,
            airlineRank: 16,
            delivered: {
              count: 782,
              by: 'Boeing',
              asOf: '2026-11-30',
              airlines: {
                basis: 'DELIVERED',
                asOf: '2026-09-30',
                most: [
                  { name: 'United', count: 62, color: '#0033A0' },
                  { name: 'ANA', count: 45, color: '#00AAE9' },
                  { name: 'Etihad', count: 37, color: '#BD8B13' },
                  { name: 'American', count: 33, color: '#0078D2' },
                  { name: 'Air Canada', count: 32, color: '#F01428' },
                ],
              },
            },
          },
        },
      },
    });
    expect(await t.calls()).toBe(before);
  });

  it('is the caller’s first time on it, or not, by the flights they saved that left', async () => {
    // None flown yet: since this flight itself.
    const melbourne = { flights: [], since: await departure(TO_MELBOURNE) };
    expect(await samePlane(TO_MELBOURNE)).toEqual(melbourne);

    // Saved, but not flown yet.
    await add(LA_TO_SF);
    expect(await samePlane(TO_MELBOURNE)).toEqual(melbourne);

    t.clock.set('2026-11-28T04:00:00Z');
    await t.poll();
    // Flown: since the earliest flown.
    const since = await departure(LA_TO_SF);
    expect(since).not.toBe(melbourne.since);
    expect(await samePlane(TO_MELBOURNE)).toEqual({ flights: [{ id: LA_TO_SF }], since });
    // The earlier one doesn't count the later.
    expect(await samePlane(LA_TO_SF)).toEqual({ flights: [], since });
  });

  it('leaves out friends’ flights, and says nothing on one', async () => {
    await add(LA_TO_SF);
    t.clock.set('2026-11-28T04:00:00Z');
    await t.poll();
    await t.app
      .get(Database)
      .db.execute(
        sql`update saved_flights set for_friend = true where leg_id = (select id from flight_legs where flight_number = '1176')`,
      );
    expect(await samePlane(TO_MELBOURNE)).toEqual({
      flights: [],
      since: await departure(TO_MELBOURNE),
    });
    expect(await samePlane(LA_TO_SF)).toBeNull();
  });
});

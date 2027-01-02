import { z } from 'zod';

import type { CallContext } from '../provider.js';
import type { CallLedger, CallSpec } from '../usage/ledger.js';
import { FakeProvider } from './fake.provider.js';

// The fake provider on its own, through a ledger that only records what it's asked.
const search: CallContext = { purpose: 'search' };

function fake(at: string) {
  const asked: CallSpec[] = [];
  const ledger: CallLedger = {
    call: async (spec, send) => {
      asked.push(spec);
      return (await send()).value;
    },
  };
  return { provider: new FakeProvider(ledger, () => new Date(at)), asked };
}

describe('the fake provider', () => {
  it('answers as AeroAPI would, endpoint by endpoint', async () => {
    const { provider, asked } = fake('2026-11-27T20:00:00Z');
    await provider.byNumber('UAL', '60', '2026-11-27', search);
    await provider.byNumber('UAL', '60', '2026-12-20', search);
    await provider.byRoute(
      { originIcao: 'KSFO', destinationIcao: 'KJFK', localDate: '2026-11-27' },
      search,
    );
    await provider.byRoute(
      { originIcao: 'KSFO', destinationIcao: null, localDate: '2026-11-27' },
      search,
    );
    expect(asked.map((spec) => [spec.endpoint, spec.maxPages])).toEqual([
      ['/flights/{ident}', 1],
      ['/schedules/{date_start}/{date_end}', 1],
      ['/schedules/{date_start}/{date_end}', 2],
      ['/schedules/{date_start}/{date_end}', 3],
    ]);
  });

  it('has nothing beyond what a timetable covers, and asks nothing for it', async () => {
    const { provider, asked } = fake('2026-11-27T20:00:00Z');
    expect(await provider.byNumber('UAL', '60', '2028-01-01', search)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('finds an aircraft’s legs over a span', async () => {
    const { provider } = fake('2026-11-27T20:00:00Z');
    const legs = await provider.aircraftLegs(
      'N27965',
      new Date('2026-11-27T12:00:00Z'),
      new Date('2026-11-28T07:00:00Z'),
      search,
    );
    expect(
      legs.map((leg) => `${leg.observation.airlineIcao}${leg.observation.flightNumber}`),
    ).toEqual(['UAL60', 'UAL1176', 'UAL1175']);
  });

  it('has where a plane is while it taxis, and nothing in the air or for a flight it doesn’t know', async () => {
    const parked = fake('2026-11-27T20:00:00Z');
    const [leg] = await parked.provider.byNumber('UAL', '60', '2026-11-27', search);
    const id = z.string().parse(leg?.observation.externalId);
    const out = z.date().parse(leg?.observation.times.scheduledOut).getTime();
    // Somewhere in the two hours from its gate time it taxis, then flies.
    const counts: number[] = [];
    for (let minutes = 0; minutes <= 120; minutes += 2) {
      const { provider } = fake(new Date(out + minutes * 60_000).toISOString());
      counts.push((await provider.groundTrack(id, search)).length);
    }
    expect(Math.max(...counts)).toBeGreaterThan(20);
    expect(await parked.provider.groundTrack(id, search)).toEqual([]);
    expect(await parked.provider.groundTrack('nobody', search)).toEqual([]);
    expect(parked.asked.at(-1)?.endpoint).toBe('/flights/{id}/track');
  });

  it('knows its own airports, and no airlines beyond the seed', async () => {
    const { provider } = fake('2026-11-27T20:00:00Z');
    expect(await provider.airport('OAK', search)).toMatchObject({
      icao: 'KOAK',
      timeZone: 'America/Los_Angeles',
    });
    expect(await provider.airport('ZZZZ', search)).toBeNull();
    expect(await provider.airline('SKW', search)).toBeNull();
  });

  it('finds a leg by its number when its id finds nothing', async () => {
    const { provider } = fake('2026-11-27T20:00:00Z');
    const found = await provider.leg(
      {
        externalId: 'FAKE-GONE',
        airlineIcao: 'TAP',
        flightNumber: '202',
        originIcao: 'KEWR',
        localDepartureDate: '2026-11-27',
      },
      search,
    );
    expect(found.map((item) => item.observation.externalId)).toEqual([
      'FAKE-TAP202-KEWR-2026-11-27',
    ]);
  });
});

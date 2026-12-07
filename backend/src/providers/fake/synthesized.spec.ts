import { hours } from '../../time.js';
import type { Observed } from '../observation.js';
import type { CallContext } from '../provider.js';
import type { CallLedger } from '../usage/ledger.js';
import type { FakeFlight } from './catalog.js';
import { FakeProvider } from './fake.provider.js';
import { synthesized } from './synthesized.js';
import { DIVERSION_AIRPORT } from './templates.js';

// Any flight number on any day (synthesized.ts): made up when no template
// flies it, the same every time, moving with the clock like a template's.
const search: CallContext = { purpose: 'search' };

function fake(at: string) {
  const clock = { now: new Date(at) };
  const ledger: CallLedger = { call: async (_spec, send) => (await send()).value };
  return { provider: new FakeProvider(ledger, () => clock.now), clock };
}

/** The made-up flight, or the test fails. */
function made(airline: string, number: string, localDate: string): FakeFlight {
  const flight = synthesized(airline, number, localDate);
  if (flight === undefined) {
    throw new Error(`No made-up flight ${airline}${number} on ${localDate}`);
  }
  return flight;
}

/** The one flight a search found, or the test fails. */
function only(found: Observed[]): Observed {
  const [first] = found;
  if (found.length !== 1 || first === undefined) {
    throw new Error(`Expected one flight, found ${String(found.length)}`);
  }
  return first;
}

const DAY = '2026-11-27';

describe('a made-up flight', () => {
  it('is found for any number of a seeded airline, the same every time and after a restart', async () => {
    const { provider } = fake('2026-11-27T12:00:00Z');
    const first = await provider.byNumber('DAL', '99999', DAY, search);
    expect(await provider.byNumber('DAL', '99999', DAY, search)).toEqual(first);
    expect(only(first).observation).toMatchObject({
      externalId: 'FAKE-DAL99999-KLAX-2026-11-27',
      airlineIcao: 'DAL',
      airlineIata: 'DL',
      flightNumber: '99999',
      origin: { icao: 'KLAX' },
      destination: { icao: 'KBNA' },
      aircraftType: 'A321',
    });
    // A fresh provider (a restart) makes the same one.
    const again = fake('2026-11-27T12:00:00Z').provider;
    expect(await again.byNumber('DAL', '99999', DAY, search)).toEqual(first);
  });

  it('flies the same route at the same time every day, departing 06:00 to 22:55 on 5-minute steps', () => {
    for (const number of ['1', '42', '777', '4321', '99999']) {
      const one = made('AAL', number, DAY).template;
      const next = made('AAL', number, '2026-11-28').template;
      expect([one.origin, one.destination, one.departs, one.registration]).toEqual([
        next.origin,
        next.destination,
        next.departs,
        next.registration,
      ]);
      expect(one.origin).not.toBe(one.destination);
      expect(one.departs).toMatch(/^(0[6-9]|1\d|2[0-2]):[0-5][05]$/u);
      expect(one.destination).not.toBe(DIVERSION_AIRPORT);
    }
  });

  it('goes on time, delayed, cancelled or diverted about as often as the contract says', () => {
    const counts = { normal: 0, delayed: 0, cancelled: 0, diverted: 0 };
    for (let number = 1; number <= 4000; number += 1) {
      counts[made('UAL', String(number + 5000), DAY).template.scenario] += 1;
    }
    expect(counts.normal).toBeGreaterThan(2700);
    expect(counts.delayed).toBeGreaterThan(600);
    expect(counts.cancelled).toBeGreaterThan(80);
    expect(counts.diverted).toBeGreaterThan(10);
  });

  it('isn’t made for an airline the seed doesn’t know, or a number that isn’t 1 to 99999', async () => {
    const { provider } = fake('2026-11-27T12:00:00Z');
    expect(await provider.byNumber('ZZZ', '123', DAY, search)).toEqual([]);
    expect(await provider.byNumber('DAL', '100000', DAY, search)).toEqual([]);
    expect(await provider.byNumber('DAL', '0', DAY, search)).toEqual([]);
    expect(await provider.byNumber('DAL', '12A', DAY, search)).toEqual([]);
  });

  it('leaves the templates’ flights as they were', async () => {
    const { provider } = fake('2026-11-27T20:00:00Z');
    expect(only(await provider.byNumber('UAL', '60', DAY, search)).observation).toMatchObject({
      externalId: 'FAKE-UAL60-KSFO-2026-11-27',
      origin: { icao: 'KSFO' },
      destination: { icao: 'YMML' },
      registration: 'N27965',
    });
    expect(synthesized('UAL', '60', DAY)).toBeUndefined();
  });

  it('goes through its phases as the clock moves, and is found again by its id and its aircraft', async () => {
    const { provider, clock } = fake('2026-11-20T12:00:00Z');
    // A week out: the timetable only, no id.
    expect(only(await provider.byNumber('DAL', '99999', DAY, search)).observation).toMatchObject({
      kind: 'schedule',
      externalId: null,
    });
    const flight = made('DAL', '99999', DAY);
    // On this day it goes as planned (the date's own roll).
    expect(flight.template.scenario).toBe('normal');
    const out = flight.scheduled.out.getTime();
    const statuses: (string | null)[] = [];
    for (const offset of [-hours(36), -hours(2), hours(1), hours(30)]) {
      clock.now = new Date(out + offset);
      const now = only(await provider.byNumber('DAL', '99999', DAY, search));
      statuses.push(now.observation.status);
      expect(now.observation.externalId).toBe(flight.externalId);
      expect(await provider.byExternalId(flight.externalId, search)).toEqual([now]);
    }
    expect(statuses).toEqual([
      'Scheduled',
      'Scheduled',
      'En Route / On Time',
      'Arrived / Gate Arrival',
    ]);
    const legs = await provider.aircraftLegs(
      flight.template.registration,
      new Date(out - hours(1)),
      new Date(out + hours(1)),
      search,
    );
    expect(legs.map((leg) => leg.observation.externalId)).toContain(flight.externalId);
  });

  it('is found by an id only if it names one', async () => {
    const { provider } = fake('2026-11-27T12:00:00Z');
    // DL 99999 leaves from KLAX, not KSFO.
    expect(await provider.byExternalId('FAKE-DAL99999-KSFO-2026-11-27', search)).toEqual([]);
    expect(await provider.byExternalId('FAKE-ZZZ1-KSFO-2026-11-27', search)).toEqual([]);
    // Further back than live data reaches.
    expect(await provider.byExternalId('FAKE-DAL99999-KLAX-2025-01-01', search)).toEqual([]);
  });
});

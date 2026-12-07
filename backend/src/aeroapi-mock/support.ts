import { newFlight, type NewFlight } from './flights.js';
import { recordsAt } from './lifecycle.js';
import type { AeroFlightRecord } from './record.js';

/**
 * TEST-PLAN.md's golden flight: UA 9500 (a number off the timetable), KSFO →
 * KLAX, out 16:00Z on 1 Dec 2026, off 16:15, on 17:25, in 17:35; jitter
 * off, so every value is the scenario's own.
 */
export function golden(scenario: string, overrides: NewFlight = {}) {
  const { flight, announcements } = newFlight(
    'test',
    {
      airline: 'UAL',
      number: '9500',
      origin: 'KSFO',
      destination: 'KLAX',
      departure: '2026-12-01T16:00:00Z',
      taxiOutMinutes: 15,
      airMinutes: 70,
      taxiInMinutes: 10,
      scenario,
      jitter: false,
      ...overrides,
    },
    Date.parse('2026-11-30T00:00:00Z'),
  );
  /** Every record at a time: HH:MM on 1 Dec, or a whole instant. */
  const all = (time: string): AeroFlightRecord[] =>
    recordsAt(
      flight,
      announcements,
      Date.parse(time.length === 5 ? `2026-12-01T${time}:00Z` : time),
    );
  const at = (time: string): AeroFlightRecord => {
    const [first] = all(time);
    if (first === undefined) {
      throw new Error('no record');
    }
    return first;
  };
  return { flight, at, all };
}

/** 1 Dec 2026 at HH:MM, as AeroAPI writes it. */
export const dec1 = (time: string) => `2026-12-01T${time}:00Z`;

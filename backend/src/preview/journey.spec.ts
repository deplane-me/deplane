import { FlightsError } from '../errors.js';
import { sandboxJourney } from './journey.js';

// A sandbox's journey: the fake's next flight flying the scenario, on the
// route asked if one does, and the clock's jump to `leadMinutes` before it.

const NOON_SFO = new Date('2026-11-27T20:00:00Z');
const ask = { scenario: 'on-time', origin: 'SFO', destination: 'LAX', leadMinutes: 170 };

describe('a sandbox’s journey', () => {
  it('takes the next one on the route leaving at least the lead from now', () => {
    expect(sandboxJourney(NOON_SFO, ask)).toEqual({
      flightId: 'UAL2115-KSFO-2026-11-27',
      startAt: new Date('2026-11-27T20:10:00Z'),
    });
  });

  it('takes any route flying the scenario when the one asked has none', () => {
    expect(sandboxJourney(NOON_SFO, { ...ask, scenario: 'delayed' }).flightId).toBe(
      // Today's leaves in 2 h 5: too soon for the lead, so tomorrow's.
      'UAL2012-KEWR-2026-11-28',
    );
    expect(sandboxJourney(NOON_SFO, { ...ask, scenario: 'diverted' }).flightId).toBe(
      'ASA330-KSEA-2026-11-28',
    );
  });

  it('refuses a scenario the fake doesn’t fly, or a lead out of range', () => {
    expect(() => sandboxJourney(NOON_SFO, { ...ask, scenario: 'runway-only' })).toThrow(
      FlightsError,
    );
    expect(() => sandboxJourney(NOON_SFO, { ...ask, leadMinutes: -1 })).toThrow(/leadMinutes/u);
    expect(() => sandboxJourney(NOON_SFO, { ...ask, leadMinutes: 1441 })).toThrow(/leadMinutes/u);
  });
});

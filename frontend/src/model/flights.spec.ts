import {
  type FlightLike,
  flightName,
  flightNameOf,
  flightStatus,
  flightTone,
  flown,
  minutesLate,
  nextPoll,
  nextPollLine,
  routeText,
} from './flights.ts';

// The Mac app's cases (DashboardTests.swift, "Flights").

/** 2026-11-15T12:00:00Z. */
const now = new Date(1_794_744_000_000);
const at = (s: number) => new Date(now.getTime() + s * 1000).toISOString();

function flight(
  changes: Partial<FlightLike> = {},
  scheduled?: string,
  estimated?: string,
): FlightLike {
  return {
    id: 'UAL2012-KEWR-2026-11-15',
    number: '2012',
    airline: { iata: 'UA', icao: 'UAL' },
    phase: 'SCHEDULED',
    nextPollAt: null,
    origin: { iata: 'EWR', icao: 'KEWR' },
    destination: { iata: 'SFO', icao: 'KSFO' },
    departure: { scheduledOut: scheduled, estimatedOut: estimated, timeZone: 'America/New_York' },
    ...changes,
  };
}

describe('a tracked flight on the board', () => {
  it('has a name and a route', () => {
    expect(flightName(flight())).toBe('UA 2012');
    expect(flightName({ airline: { iata: null, icao: 'XAX' }, number: '60' })).toBe('XAX 60');
    expect(routeText(flight())).toBe('EWR → SFO');
    expect(routeText({ origin: { iata: null, icao: 'YMML' }, destination: null })).toBe('YMML → —');
  });

  it('names a flight from its id when it isn’t tracked', () => {
    const flights = [flight()];
    expect(flightNameOf('UAL2012-KEWR-2026-11-15', flights)).toBe('UA 2012');
    expect(flightNameOf('UAL60-KSFO-2026-11-15', flights)).toBe('UAL 60');
    expect(flightNameOf('N12345', [])).toBe('N 12345');
    expect(flightNameOf('1234', [])).toBe('1234');
    expect(flightNameOf(null, flights)).toBe('A flight');
  });

  it('has a status tag in its tone', () => {
    expect(flightStatus(flight({ phase: 'EN_ROUTE' }), now)).toEqual({
      text: 'IN THE AIR',
      tone: 'air',
    });
    expect(flightStatus(flight(undefined, at(3600), at(3600 + 25 * 60)), now)).toEqual({
      text: '25 MIN LATE',
      tone: 'late',
    });
    expect(flightStatus(flight(undefined, at(3600)), now)).toEqual({ text: 'ON TIME', tone: 'ok' });
    // 2026-12-12 14:00 UTC is a Saturday, 9 AM in Newark.
    expect(flightStatus(flight(undefined, '2026-12-12T14:00:00Z'), now).text).toBe('SAT 12 DEC');
    expect(flightStatus(flight({ phase: 'CANCELLED' }), now).tone).toBe('broken');
    expect(flightStatus(flight({ phase: 'DIVERTED' }), now)).toEqual({
      text: 'DIVERTED',
      tone: 'late',
    });
    expect(flightStatus(flight({ phase: 'ARRIVED' }), now)).toEqual({
      text: 'LANDED',
      tone: 'neutral',
    });
    expect(flightStatus(flight(), now)).toEqual({ text: 'SCHEDULED', tone: 'neutral' });
    expect(flightTone(flight({ phase: 'DEPARTED' }), now)).toBe('air');
    expect(minutesLate(flight(undefined, at(0)))).toBeNull();
  });

  it('knows the part flown', () => {
    expect(flown(flight({ phase: 'EN_ROUTE', progress: 0.68 }))).toBe(0.68);
    expect(flown(flight({ phase: 'EN_ROUTE', progress: null }))).toBe(0);
    expect(flown(flight({ phase: 'SCHEDULED', progress: 0.5 }))).toBe(0);
    expect(flown(flight({ phase: 'ARRIVED' }))).toBe(1);
  });

  it('says when it’s polled next', () => {
    expect(nextPollLine(flight(), now, 'UTC')).toBe('not polling');
    expect(nextPollLine(flight({ nextPollAt: at(-5) }), now, 'UTC')).toBe('polling now');
    expect(nextPollLine(flight({ nextPollAt: at(252) }), now, 'UTC')).toBe('next in 4 min');
    expect(nextPollLine(flight({ nextPollAt: at(20) }), now, 'UTC')).toBe('next in 1 min');
    expect(nextPollLine(flight({ nextPollAt: '2026-11-15T19:55:00Z' }), now, 'UTC')).toBe(
      'next 7:55 PM',
    );
    // Friday 20 November, 9 AM.
    expect(nextPollLine(flight({ nextPollAt: '2026-11-20T09:00:00Z' }), now, 'UTC')).toBe(
      'next Fri 9 AM',
    );
  });

  it('finds the soonest poll', () => {
    const polls = [{ nextPollAt: at(600) }, { nextPollAt: null }, { nextPollAt: at(60) }];
    expect(nextPoll(polls)).toEqual(new Date(at(60)));
    expect(nextPoll([{ nextPollAt: null }])).toBeNull();
  });
});

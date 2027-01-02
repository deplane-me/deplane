import type { Observation } from '../providers/observation.js';
import { shouldLook, usualTerminals } from './usual-terminal.js';

// Made-up legs of one number between two made-up airports' codes.

const airport = (icao: string) => ({
  icao,
  iata: null,
  lid: null,
  timeZone: null,
  name: null,
  city: null,
});

function leg(
  day: number,
  departureTerminal: string | null,
  arrivalTerminal: string | null,
  more: Partial<Observation> = {},
): Observation {
  const at = new Date(Date.UTC(2026, 10, day, 14));
  return {
    provider: 'fake',
    externalId: `X-${String(day)}`,
    kind: 'live',
    airlineIcao: 'XXX',
    airlineIata: null,
    flightNumber: '1',
    origin: airport('KAAA'),
    destination: airport('KBBB'),
    plannedDestination: null,
    cancelled: false,
    diverted: false,
    times: {
      scheduledOut: at,
      estimatedOut: null,
      actualOut: null,
      scheduledOff: null,
      estimatedOff: null,
      actualOff: null,
      scheduledOn: null,
      estimatedOn: null,
      actualOn: null,
      scheduledIn: null,
      estimatedIn: null,
      actualIn: null,
    },
    departureGate: null,
    departureTerminal,
    arrivalGate: null,
    arrivalTerminal,
    baggage: null,
    departureRunway: null,
    arrivalRunway: null,
    registration: null,
    aircraftType: null,
    seats: null,
    inboundExternalId: null,
    codeshares: [],
    distanceMiles: null,
    progressPercent: null,
    status: null,
    ...more,
  };
}

describe('usualTerminals', () => {
  it('takes the most common terminal at each end, from legs between the same airports', () => {
    const legs = [leg(1, '4', 'B'), leg(2, '4', 'B'), leg(3, '8', 'B'), leg(4, '4', null)];
    expect(usualTerminals(legs, 'KAAA', 'KBBB')).toMatchObject({
      departure: '4',
      arrival: 'B',
    });
  });

  it('breaks a tie with the most recent', () => {
    const legs = [leg(1, '4', null), leg(2, '4', null), leg(3, '8', null), leg(5, '8', null)];
    expect(usualTerminals(legs, 'KAAA', 'KBBB').departure).toBe('8');
  });

  it('needs two legs agreeing: one is too thin to call usual', () => {
    expect(usualTerminals([leg(1, '4', 'B')], 'KAAA', 'KBBB')).toMatchObject({
      departure: null,
      arrival: null,
    });
    expect(usualTerminals([leg(1, '4', 'B'), leg(2, '8', 'C')], 'KAAA', 'KBBB')).toMatchObject({
      departure: null,
      arrival: null,
    });
    expect(usualTerminals([], 'KAAA', 'KBBB')).toMatchObject({
      departure: null,
      arrival: null,
    });
  });

  it('takes the runways by the same rule, one end without the other', () => {
    const legs = [
      leg(1, '4', 'B', { departureRunway: '24L', arrivalRunway: '26R' }),
      leg(2, '4', 'B', { departureRunway: '24L', arrivalRunway: '27L' }),
      leg(3, '4', 'B', { departureRunway: '25R', arrivalRunway: '08L' }),
      // Diverted: it landed on another airport's runway.
      leg(4, '4', 'B', {
        departureRunway: '25R',
        arrivalRunway: '27L',
        diverted: true,
      }),
      leg(5, '4', 'B', { departureRunway: '24L' }),
    ];
    expect(usualTerminals(legs, 'KAAA', 'KBBB')).toEqual({
      departure: '4',
      arrival: 'B',
      departureRunway: '24L',
      arrivalRunway: null,
    });
  });

  it('leaves out cancelled legs, diverted arrivals, and legs from or to elsewhere', () => {
    const legs = [
      leg(1, '4', 'B', { cancelled: true }),
      leg(2, '4', 'B', { diverted: true }),
      leg(3, '4', 'B', { origin: airport('KCCC'), destination: airport('KDDD') }),
      leg(4, '4', 'B'),
    ];
    expect(usualTerminals(legs, 'KAAA', 'KBBB')).toMatchObject({
      departure: '4',
      arrival: null,
    });
  });
});

describe('shouldLook', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

  it('looks while an end has no terminal and it leaves in over 6 hours', () => {
    expect(shouldLook({ depTerminal: null, arrTerminal: '3', leaves: inHours(30) }, now)).toEqual({
      look: true,
      why: 'no departure terminal yet, and it leaves in over 6 hours',
    });
    expect(shouldLook({ depTerminal: '4', arrTerminal: null, leaves: inHours(7) }, now).look).toBe(
      true,
    );
  });

  it('doesn’t when both are known, it leaves within 6 hours, or there’s no time', () => {
    expect(shouldLook({ depTerminal: '4', arrTerminal: '3', leaves: inHours(30) }, now).why).toBe(
      'both terminals are known',
    );
    expect(shouldLook({ depTerminal: null, arrTerminal: null, leaves: inHours(6) }, now).look).toBe(
      false,
    );
    expect(shouldLook({ depTerminal: null, arrTerminal: null, leaves: null }, now).look).toBe(
      false,
    );
  });
});

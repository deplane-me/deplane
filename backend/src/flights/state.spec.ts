import { emptyTimes, type Observation } from '../providers/observation.js';
import type { Placed } from './placement.service.js';
import type { StateRow } from './record.js';
import { designatorsOf, nextState } from './state.js';

const NOW = new Date('2026-11-27T20:00:00Z');

const observation = (overrides: Partial<Observation> = {}): Observation => ({
  provider: 'fake',
  externalId: 'X-1',
  kind: 'live',
  airlineIcao: 'UAL',
  airlineIata: 'UA',
  flightNumber: '60',
  origin: { icao: 'KSFO', iata: 'SFO', lid: null, timeZone: null, name: null, city: null },
  destination: { icao: 'YMML', iata: 'MEL', lid: null, timeZone: null, name: null, city: null },
  cancelled: false,
  diverted: false,
  times: { ...emptyTimes(), scheduledOut: new Date('2026-11-28T06:55:00Z') },
  departureGate: 'G98',
  departureTerminal: 'I',
  arrivalGate: null,
  arrivalTerminal: null,
  baggage: null,
  departureRunway: null,
  arrivalRunway: null,
  registration: 'N27965',
  aircraftType: 'B789',
  seats: null,
  inboundExternalId: null,
  codeshares: ['ANZ9060', 'not-an-ident'],
  distanceMiles: 7856,
  progressPercent: null,
  status: 'Scheduled',
  plannedDestination: null,
  ...overrides,
});

const placed = (item: Observation, destinationIcao = 'YMML'): Placed => ({
  dataSource: 'live',
  observed: { observation: item, raw: {} },
  key: {
    airlineIcao: 'UAL',
    flightNumber: '60',
    originIcao: 'KSFO',
    localDepartureDate: '2026-11-27',
  },
  id: 'UAL60-KSFO-2026-11-27',
  destinationIcao,
  plannedDestinationIcao: 'YMML',
});

const stored = (item: Observation): StateRow => ({
  legId: 'leg-1',
  dataSource: 'live',
  ...nextState(undefined, placed(item), item, null, NOW),
  reported: {},
  updatedAt: NOW,
  version: 1,
});

describe('nextState', () => {
  it('takes a live observation whole', () => {
    expect(nextState(undefined, placed(observation()), observation(), null, NOW)).toMatchObject({
      phase: 'scheduled',
      plannedDestIcao: 'YMML',
      actualDestIcao: null,
      depGate: 'G98',
      kind: 'live',
    });
  });

  it('lets a timetable entry move only the schedule of a live state', () => {
    const live = stored(observation());
    const timetable = observation({
      kind: 'schedule',
      departureGate: null,
      registration: null,
      times: { ...emptyTimes(), scheduledOut: new Date('2026-11-28T07:10:00Z') },
    });
    expect(nextState(live, placed(timetable), timetable, null, NOW)).toMatchObject({
      scheduledOut: new Date('2026-11-28T07:10:00Z'),
      depGate: 'G98',
      aircraftRegistration: 'N27965',
      kind: 'live',
    });
  });

  it('keeps a gate, terminal or belt the provider stops giving, and takes a new one', () => {
    const before = stored(
      observation({
        arrivalGate: '92',
        arrivalTerminal: 'C',
        baggage: '4',
        arrivalRunway: '16',
        departureGate: 'G98',
      }),
    );
    const dropped = observation({
      departureGate: null,
      departureTerminal: null,
      arrivalGate: null,
      arrivalTerminal: null,
      baggage: null,
    });
    expect(nextState(before, placed(dropped), dropped, null, NOW)).toMatchObject({
      depGate: 'G98',
      depTerminal: 'I',
      arrGate: '92',
      arrTerminal: 'C',
      baggage: '4',
      arrRunway: '16',
    });
    const moved = observation({ arrivalGate: '94' });
    expect(nextState(before, placed(moved), moved, null, NOW)).toMatchObject({
      arrGate: '94',
      arrTerminal: 'C',
    });
  });

  it('keeps the seat counts a timetable gave when a live record has none', () => {
    const seats = { first: 0, business: 20, economy: 159 };
    const timetable = observation({ kind: 'schedule', seats });
    const before = stored(timetable);
    expect(before).toMatchObject({ seatsFirst: 0, seatsBusiness: 20, seatsEconomy: 159 });
    const live = observation({ seats: null });
    const after = nextState(before, placed(live), live, null, NOW);
    expect(after).toMatchObject({ kind: 'live', seatsBusiness: 20, seatsEconomy: 159 });
    const later = observation({ kind: 'schedule', seats: null });
    const stillLive = { ...before, ...after };
    expect(nextState(stillLive, placed(later), later, null, NOW)).toMatchObject({
      seatsFirst: 0,
      seatsBusiness: 20,
      seatsEconomy: 159,
    });
    const refiled = observation({
      kind: 'schedule',
      seats: { first: 0, business: 16, economy: 162 },
    });
    expect(nextState(stillLive, placed(refiled), refiled, null, NOW)).toMatchObject({
      seatsBusiness: 16,
      seatsEconomy: 162,
    });
  });

  it('takes a live record’s seat counts only where there are none', () => {
    const short = observation({ seats: { first: 0, business: 44, economy: 78 } });
    expect(nextState(undefined, placed(short), short, null, NOW)).toMatchObject({
      seatsBusiness: 44,
      seatsEconomy: 78,
    });
    const filed = stored(
      observation({ kind: 'schedule', seats: { first: 0, business: 44, economy: 120 } }),
    );
    expect(nextState(filed, placed(short), short, null, NOW)).toMatchObject({ seatsEconomy: 120 });
  });

  it('drops the seat counts when the aircraft is changed for another type', () => {
    const before = stored(observation({ seats: { first: 0, business: 48, economy: 209 } }));
    const swapped = observation({ aircraftType: 'B77W' });
    expect(nextState(before, placed(swapped), swapped, null, NOW)).toMatchObject({
      seatsFirst: null,
      seatsBusiness: null,
      seatsEconomy: null,
    });
    const other = observation({
      aircraftType: 'B77W',
      seats: { first: 0, business: 60, economy: 290 },
    });
    expect(nextState(before, placed(other), other, null, NOW)).toMatchObject({
      seatsBusiness: 60,
      seatsEconomy: 290,
    });
  });

  it('keeps no time, flag or aircraft the provider stops giving', () => {
    const estimate = new Date('2026-11-28T07:20:00Z');
    const before = stored(
      observation({ cancelled: true, times: { ...emptyTimes(), estimatedOut: estimate } }),
    );
    const after = observation({ registration: null });
    expect(nextState(before, placed(after), after, null, NOW)).toMatchObject({
      phase: 'scheduled',
      estimatedOut: null,
      aircraftRegistration: null,
    });
  });

  it('keeps no arrival gate, terminal or belt through a diversion: they were the other airport’s', () => {
    const before = stored(
      observation({
        arrivalGate: '92',
        arrivalTerminal: 'C',
        baggage: '4',
        arrivalRunway: '16',
      }),
    );
    const diverted = observation({ diverted: true });
    expect(nextState(before, placed(diverted, 'YSSY'), diverted, null, NOW)).toMatchObject({
      depGate: 'G98',
      arrGate: null,
      arrTerminal: null,
      baggage: null,
      arrRunway: null,
    });
  });

  it('takes the planned destination from a first sight already diverted', () => {
    const diverted = observation({ diverted: true });
    expect(nextState(undefined, placed(diverted, 'YSSY'), diverted, null, NOW)).toMatchObject({
      phase: 'diverted',
      plannedDestIcao: 'YMML',
      actualDestIcao: 'YSSY',
    });
  });

  it('keeps the planned destination through a diversion', () => {
    const before = stored(observation());
    const diverted = observation({ diverted: true });
    expect(nextState(before, placed(diverted, 'YSSY'), diverted, null, NOW)).toMatchObject({
      phase: 'diverted',
      plannedDestIcao: 'YMML',
      actualDestIcao: 'YSSY',
    });
  });
});

describe('designatorsOf', () => {
  it('lists its own number and the codeshares that are idents', () => {
    expect(designatorsOf('leg-1', observation())).toEqual([
      { legId: 'leg-1', airlineIcao: 'UAL', flightNumber: '60', isOperating: true },
      { legId: 'leg-1', airlineIcao: 'ANZ', flightNumber: '9060', isOperating: false },
    ]);
  });

  it('lists each number once, its own first', () => {
    expect(
      designatorsOf('leg-1', observation({ codeshares: ['UAL60', 'ANZ9060', 'ANZ9060'] })),
    ).toEqual([
      { legId: 'leg-1', airlineIcao: 'UAL', flightNumber: '60', isOperating: true },
      { legId: 'leg-1', airlineIcao: 'ANZ', flightNumber: '9060', isOperating: false },
    ]);
  });
});

import type { RegisteredPlane } from './aircraft-files.js';
import { rankByAge, registeredPlane, typeFleet } from './aircraft-registry.js';

const plane = (registration: string, over: Partial<RegisteredPlane> = {}): RegisteredPlane => ({
  registration,
  typeCode: 'B789',
  built: null,
  certifiedOn: null,
  serialNumber: null,
  transponderCode: null,
  engine: null,
  airline: null,
  customerModel: null,
  earlier: [],
  ...over,
});

describe('a plane in the registry', () => {
  it('is found by its tail number', () => {
    expect(registeredPlane('N27965', 'B789')).toEqual({
      registration: 'N27965',
      typeCode: 'B789',
      built: 2016,
      certifiedOn: '2016-02-20',
      serialNumber: '37815',
      transponderCode: 'A2CB33',
      engine: { maker: 'GE', name: 'GEnx-1B', thrustPounds: 76_700 },
      airline: 'UAL',
      customerModel: null,
      earlier: [],
    });
    expect(registeredPlane('N27965', null)?.typeCode).toBe('B789');
  });

  it('is an E175 by either of its codes', () => {
    const embraer = registeredPlane('N103HQ', 'E75S');
    expect(embraer?.typeCode).toBe('E175');
    expect(registeredPlane('N103HQ', 'E75L')).toBe(embraer);
    expect(registeredPlane('N103HQ', 'E170')).toBeUndefined();
    expect(typeFleet('E75L', 'UAL')).toEqual(typeFleet('E175', 'UAL'));
  });

  it('isn’t one of another type with its tail number, nor one from elsewhere', () => {
    expect(registeredPlane('N27965', 'B738')).toBeUndefined();
    expect(registeredPlane('CS-TUA', 'A339')).toBeUndefined();
    expect(registeredPlane('CS-TUA', null)).toBeUndefined();
  });
});

describe('a plane’s rank by age', () => {
  const mine = plane('N2', { built: 2016, certifiedOn: '2016-02-20' });

  it('goes by the year it was built, then the day it was certified', () => {
    const others = [
      plane('N1', { built: 2016, certifiedOn: '2016-02-19' }),
      plane('N3', { built: 2015 }),
      plane('N4', { built: 2017 }),
      // Bought secondhand, so certified again.
      plane('N5', { built: 1999, certifiedOn: '2018-06-01' }),
    ];
    expect(rankByAge(mine, [...others, mine])).toBe(4);
  });

  it('isn’t given when a missing date could change it', () => {
    expect(rankByAge(mine, [mine, plane('N1', { built: 2016 })])).toBeNull();
    expect(rankByAge(mine, [mine, plane('N1')])).toBeNull();
    const again = plane('N1', { built: 2016, certifiedOn: '2024-01-01' });
    expect(rankByAge(mine, [mine, again])).toBeNull();
  });
});

describe('a type’s planes', () => {
  it('are counted by year, for the airline and in all', () => {
    const fleet = typeFleet('B789', 'UAL', registeredPlane('N27965', 'B789'));
    expect(fleet).toMatchObject({
      registered: 121,
      airlineRegistered: 66,
      airlineRank: 16,
    });
    expect(fleet?.years.find(({ year }) => year === 2016)).toEqual({
      year: 2016,
      registered: 10,
      airlineRegistered: 6,
    });
    // A year with none is there, so a chart has no gap to guess at.
    expect(fleet?.years.find(({ year }) => year === 2022)?.registered).toBe(0);
    expect(fleet?.engines).toEqual([
      { maker: 'GE', name: 'GEnx-1B', registered: 110 },
      { maker: 'Rolls-Royce', name: 'Trent 1000', registered: 2 },
    ]);
    expect(fleet?.delivered).toMatchObject({
      count: 782,
      by: 'Boeing',
      asOf: '2026-11-30',
    });
  });

  it('have the airlines with the most worldwide, in their colours', () => {
    const airlines = typeFleet('B789', 'UAL')?.delivered?.airlines;
    expect(airlines).toMatchObject({ basis: 'DELIVERED', asOf: '2026-09-30' });
    expect(airlines?.most[0]).toEqual({
      name: 'United',
      count: 62,
      color: '#0033A0',
    });
    expect(airlines?.most).toHaveLength(5);
  });

  it.each(['A320', 'A332', 'B738', 'B764', 'B789'])('has %s’s airlines the most first', (type) => {
    const counts = typeFleet(type, 'UAL')?.delivered?.airlines?.most.map(({ count }) => count);
    expect(counts).toEqual(counts?.toSorted((a, b) => b - a));
    expect(counts?.length).toBeGreaterThan(1);
  });

  it('leave the airline out when its count isn’t one to trust', () => {
    // Many of United's are registered to trustees, so the count here is short.
    const fleet = typeFleet('B39M', 'UAL');
    expect(fleet).toMatchObject({ airlineRegistered: null, airlineRank: null });
    expect(fleet?.years.every((year) => year.airlineRegistered === null)).toBe(true);
    expect(typeFleet('B789', 'QFA')?.airlineRegistered).toBeNull();
  });

  it('rank only the airline’s own plane', () => {
    const americans = typeFleet('B789', 'UAL', plane('N1', { airline: 'AAL' }));
    expect(americans).toMatchObject({
      airlineRegistered: 66,
      airlineRank: null,
    });
  });

  it('are unknown for a type that’s not counted', () => {
    expect(typeFleet('AT76', 'UAL')).toBeUndefined();
  });

  it('are known worldwide for a type with none in the US', () => {
    expect(typeFleet('A35K', 'QTR')).toMatchObject({
      registered: 0,
      airlineRegistered: null,
      years: [],
      engines: [],
      delivered: { count: 124, by: 'Airbus' },
    });
  });
});

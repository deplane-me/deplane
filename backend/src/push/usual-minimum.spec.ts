import { usualMinimum } from './usual-minimum.js';

// The app tests the same cases on its copy (deplane-ios,
// Tests/UsualMinimumTests.swift): change both together.

const COUNTRIES: Record<string, string> = {
  JFK: 'US',
  LGA: 'US',
  ORD: 'US',
  SJU: 'PR',
  LHR: 'GB',
  DUB: 'IE',
  CDG: 'FR',
  FRA: 'DE',
  ZRH: 'CH',
  YYZ: 'CA',
  YVR: 'CA',
  YUL: 'CA',
  YHZ: 'CA',
  YYT: 'CA',
  DEL: 'IN',
  HND: 'JP',
  ITM: 'JP',
  CTS: 'JP',
};
const place = (iata: string) => ({ iata, countryCode: COUNTRIES[iata] ?? null });

/** The usual minimum of "LHR JFK ORD", both flights on `airlines`. */
const least = (route: string, ...airlines: (string | null)[]) => {
  const [from = '', at = '', to = ''] = route.split(' ');
  return usualMinimum({ from: place(from), at: place(at), to: place(to) }, airlines);
};

describe('the usual minimum to connect', () => {
  it.each([
    ['LGA ORD JFK', 30],
    ['ORD JFK LHR', 60],
    ['LHR JFK ORD', 90],
    ['LHR JFK CDG', 90],
  ])('is a worldwide default by whether each flight is domestic: %s, %i', (route, minutes) => {
    expect(least(route, 'BA', 'AA')).toBe(minutes);
  });

  it.each([
    ['ZRH FRA CDG', 30],
    ['CDG FRA LHR', 60],
    ['LHR FRA CDG', 90],
    ['LHR DUB CDG', 90],
    ['SJU JFK ORD', 30],
  ])('counts Schengen, and the US with Puerto Rico, as one country: %s, %i', (route, minutes) => {
    expect(least(route, 'LH', 'LH')).toBe(minutes);
  });

  it('isn’t known without all three countries', () => {
    expect(least('XXX JFK ORD', 'AA', 'AA')).toBeNull();
    expect(least('LHR XXX ORD', 'AA', 'AA')).toBeNull();
    expect(least('LHR JFK XXX', 'AA', 'AA')).toBeNull();
  });

  it.each([
    ['YVR YYZ YUL', 50],
    ['LHR YYZ YHZ', 75],
    ['LHR YYZ YVR', 90],
    ['LHR YYZ LGA', 105],
    ['LHR YYZ JFK', 85],
    ['JFK YYZ YVR', 80],
    ['DEL YUL YYZ', 130],
    ['DEL YUL YVR', 90],
    ['LHR YYT YYZ', 60],
    ['JFK YYT YYZ', 90],
  ])('is an airline’s own at an airport, its first that fits: %s, %i', (route, minutes) => {
    expect(least(route, 'AC', 'AC')).toBe(minutes);
  });

  it('is an airline’s own only when both flights are on it', () => {
    expect(least('YVR YYZ YUL', 'AC', 'WS')).toBe(30);
    expect(least('YVR YYZ YUL', 'AC', null)).toBe(30);
    expect(least('ITM HND CTS', 'NH', 'NH')).toBe(35);
    expect(least('ITM HND LHR', 'NH', 'NH')).toBe(70);
    // The ANA page gives none between international flights.
    expect(least('LHR HND DEL', 'NH', 'NH')).toBe(90);
  });

  it('is shorter between two Jazz flights', () => {
    expect(least('YYZ YHZ YYT', 'QK', 'QK')).toBe(25);
    expect(least('YYZ YHZ YYT', 'AC', 'QK')).toBe(30);
  });
});

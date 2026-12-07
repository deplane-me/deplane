import type { AirportRow } from '../reference/reference.service.js';
import { airportOf } from './views.js';

const SFO: AirportRow = {
  icao: 'KSFO',
  iata: 'SFO',
  lid: 'SFO',
  name: 'San Francisco International',
  city: 'San Francisco',
  countryCode: 'US',
  latitude: 37.62,
  longitude: -122.37,
  timeZone: 'America/Los_Angeles',
  source: 'ourairports',
  updatedAt: new Date(0),
};

describe('airportOf', () => {
  it('gives a stored airport’s coordinates, both ways', () => {
    expect(airportOf(SFO, 'KSFO')).toMatchObject({
      latitude: 37.62,
      longitude: -122.37,
      coordinates: { latitude: 37.62, longitude: -122.37 },
    });
  });

  it('gives an airport reduced to its codes no coordinates, and 0 in the deprecated pair', () => {
    const expired = { ...SFO, name: 'KSFO', latitude: null, longitude: null, source: 'expired' };
    expect(airportOf(expired, 'KSFO')).toMatchObject({
      latitude: 0,
      longitude: 0,
      coordinates: null,
    });
  });

  it('gives one it has no row for no coordinates either', () => {
    expect(airportOf(null, 'ZZZZ')).toMatchObject({
      name: 'ZZZZ',
      latitude: 0,
      longitude: 0,
      coordinates: null,
    });
  });
});

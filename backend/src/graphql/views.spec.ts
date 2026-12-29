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
  it('gives a stored airport’s coordinates, and iOS 1.0’s two fields', () => {
    expect(airportOf(SFO, 'KSFO')).toMatchObject({
      coordinates: { latitude: 37.62, longitude: -122.37 },
      latitude: 37.62,
      longitude: -122.37,
    });
  });

  it('gives an airport reduced to its codes no coordinates', () => {
    const expired = {
      ...SFO,
      name: 'KSFO',
      latitude: null,
      longitude: null,
      source: 'expired',
    };
    expect(airportOf(expired, 'KSFO')).toMatchObject({
      coordinates: null,
      latitude: 0,
      longitude: 0,
    });
  });

  it('gives one it has no row for no coordinates either', () => {
    expect(airportOf(null, 'ZZZZ')).toMatchObject({ name: 'ZZZZ', coordinates: null });
  });
});

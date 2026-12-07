import { drawsGlobe, facing, focusOf, type GlobeRoute, globeRoutes, midpoint } from './globe.ts';

const SFO = { coordinates: { latitude: 37.62, longitude: -122.38 } };
const MEL = { coordinates: { latitude: -37.67, longitude: 144.84 } };
const EWR = { coordinates: { latitude: 40.69, longitude: -74.17 } };
/** An airport the server knows only by its codes. */
const UNPLACED = { coordinates: null };

describe('the globe', () => {
  it('draws the flights still to fly or flying, the position of one in the air', () => {
    const routes = globeRoutes([
      { id: 'a', phase: 'EN_ROUTE', origin: SFO, destination: MEL, position: SFO.coordinates },
      { id: 'b', phase: 'SCHEDULED', origin: EWR, destination: SFO, position: null },
      { id: 'c', phase: 'LANDED', origin: EWR, destination: SFO },
      { id: 'd', phase: 'CANCELLED', origin: EWR, destination: SFO },
      { id: 'e', phase: 'SCHEDULED', origin: null, destination: SFO },
      { id: 'f', phase: 'SCHEDULED', origin: SFO, destination: undefined },
      { id: 'g', phase: 'SCHEDULED', origin: SFO, destination: EWR, position: SFO.coordinates },
      { id: 'h', phase: 'EN_ROUTE', origin: UNPLACED, destination: SFO, position: SFO.coordinates },
      { id: 'i', phase: 'SCHEDULED', origin: SFO, destination: UNPLACED },
    ]);
    expect(routes).toEqual([
      { id: 'a', from: [37.62, -122.38], to: [-37.67, 144.84], at: [37.62, -122.38], flying: true },
      { id: 'b', from: [40.69, -74.17], to: [37.62, -122.38], flying: false },
      { id: 'g', from: [37.62, -122.38], to: [40.69, -74.17], flying: false },
    ]);
  });

  it('faces a place: 90°W at phi 0, the tilt its latitude within 0.6 rad', () => {
    expect(facing([0, -90]).phi).toBeCloseTo(0);
    expect(facing([0, 0]).phi).toBeCloseTo(1.5 * Math.PI);
    expect(facing([0, 90]).phi).toBeCloseTo(Math.PI);
    expect(facing([0, 180]).phi).toBeCloseTo(0.5 * Math.PI);
    expect(facing([20, 0]).theta).toBeCloseTo(20 * (Math.PI / 180));
    expect(facing([80, 0]).theta).toBe(0.6);
    expect(facing([-80, 0]).theta).toBe(-0.6);
  });

  it('looks at the flight in the air, else the next to leave, else the North Atlantic', () => {
    const flying: GlobeRoute = { id: 'a', from: [0, 0], to: [0, 90], flying: true };
    const next: GlobeRoute = { id: 'b', from: [10, 20], to: [0, 0], flying: false };
    expect(focusOf([next, { ...flying, at: [1, 2] }])).toEqual([1, 2]);
    const [lat, lon] = focusOf([next, { ...flying, from: [0, 0], to: [0, 90] }]);
    expect(lat).toBeCloseTo(0);
    expect(lon).toBeCloseTo(45);
    expect(focusOf([next])).toEqual([10, 20]);
    expect(focusOf([])).toEqual([30, -40]);
  });

  it('finds the great circle’s midpoint, across the date line too', () => {
    const [lat, lon] = midpoint([0, 170], [0, -170]);
    expect(lat).toBeCloseTo(0);
    expect(Math.abs(lon)).toBeCloseTo(180);
    const [north] = midpoint([40, -74], [51.5, 0]);
    expect(north).toBeGreaterThan(48);
  });

  it('draws only with WebGL and motion allowed', () => {
    expect(drawsGlobe({ webgl: true, reducedMotion: false })).toBe(true);
    expect(drawsGlobe({ webgl: false, reducedMotion: false })).toBe(false);
    expect(drawsGlobe({ webgl: true, reducedMotion: true })).toBe(false);
  });
});
